# 09 — Service flow: choosing a service and asking for it (v1.0)

_Status: approved by the product owner on 2026-12-07 (simulator «service-request-simulator-redesign.html»); built 2026-12-07 → 2026-12-08, phases 1–6 · Owner: Salman Khajeh_

This document describes how a company learns about the fund's services, asks for one, and reaches the credit limit and
the route's worksheet. It joins the credit case (doc 07) to the services the fund actually offers. The interactive
simulator that the product owner approved is the reference for every screen named here.

## 1. Decisions (2026-12-05 → 2026-12-07)

| # | Decision |
|---|---|
| S1 | **Two kinds of service.** *Facilities* (7 routes: prototype, pre-industrial, industrial, working capital — growth, working capital — contract, leasing, istisna) need a **Ghazal inquiry** first. The **guarantee is separate and needs no inquiry.** Investment, consultation and the VP letter route are open to every company. |
| S2 | **Ghazal is manual** (D1): the fund's expert reads Ghazal and records the result (knowledge-based status and validity, products, stage, sales, remarks); then opens the routes the company may use, **each with a ceiling**, and writes a message. Closed routes carry a reason the company sees. |
| S3 | **Reassessment** (D6): after 12 months, or sooner when the company's Ghazal record changed (the company writes what changed). Opened routes stay usable while it runs; a declined reassessment keeps the previous result. |
| S4 | **Service rules** (Innovation and Prosperity Fund guidelines), versioned, edited by the credit manager or analyst: sales ≤ 7 bn toman → every service; 7–70 bn → all but prototyping; > 70 bn → none (guarantee included — confirmed). Caps: prototyping 1 bn free / 2 bn with the Innovation Fund's approval; working capital 2 / 8; pre-industrial and industrial 4 / 8. Sales come from registration (last tax return or statement), editable, verified in the case. |
| S5 | **Request letter**: subject, amount (≤ the opened ceiling and the guideline cap) and the kinds of collateral the company **can offer** (cheque, promissory note, property, bank guarantee, securities). The committee decides the collateral. Signed by the signatory — OTP step-up now; the **Jibit digital signature** replaces it (D5, waiting on Jibit). |
| S6 | **A case opens only for a reason**: a signed letter, an investment request sent to credit scoring, or the fund opening crowdfunding (later the VP route). Choosing "financing" at registration no longer opens it. |
| S7 | **Letter against the limit**: with a valid limit the letter is checked at once; otherwise it waits and is checked when the limit is released or adjusted. Capacity: a facility uses the facility ceiling of the class (cheque, or first-degree mortgage when property is offered); a guarantee uses what is left of the limit, scaled to the class. Fits → the **worksheet** opens; short → the company chooses: reduce to the capacity, add property (when that suffices), ask for a limit review, or cancel. The company never sees the usage method (D3). |
| S8 | **Tokenised financing (the old application wizard)** is opened per company by the fund manager after an investment review (crowdfunding). Without it, `POST applications` answers `403 CROWDFUNDING_NOT_OPEN`. |
| S9 | After the committee the company sees what to bring, signs the commitments digitally, and the fund's staff follow the contract up **in person** (D4). |
| S10 | Home (design v2): one next step, four choices (facilities, guarantee, investment, consultation), requests in progress, help. Wallet and holdings move to the **assets** tab, which also shows the company's investments. |
| S12 | (2026-12-07) The case's own free-text request letter is **no longer needed**: the signed service letter replaces it (the `letter_missing` blocker and the case screen's letter card are removed; the old endpoints stay for compatibility). The > 70 bn toman band **also closes the guarantee** (confirmed). |
| S13 | (2026-12-07) **Investment requests** (D7): the company introduces a project (title, summary, stage, amount). The tokenisation officer or the fund manager answers **more documents** (the company replies and sends it back), **credit scoring** (the credit case opens) or **reject**; **crowdfunding** is the fund manager's alone and opens the tokenised application (and the case, which the application's limit needs). One open request per company. A company may receive services and invest; its holdings show in the assets tab. |
| S14 | (2026-12-08) **Crowdfunding comes only from the investment request path.** A company the fund selected (investment request → crowdfunding) files the crowdfunding application; screening and the limit check as before; then the **committee** step, recorded by the fund manager (meeting date, summary, conditions): approval checks the limit again and deducts the amount. The fund manager's direct crowdfunding switch now only closes it (`USE_INVESTMENT_REQUEST`). |
| S15 | (2026-12-08) **Offering terms**: the tokenisation officer prepares them from the approved application (title, summary, target ≤ approved amount, unit price — default 1,000,000 toman, investor and company rates — company ≥ investor, duration, a subscription window of at most 90 days, min/max units per company, the rule if the target is not reached, close on target) and sends them once the financing contract is signed in person; the fund manager (not the preparer or sender) returns or **publishes** them. Series code `TP<Jalali year>-nnn`. |
| S16 | (2026-12-08) **Investment opportunities**: every verified company except the project's own may invest in published offerings, from its wallet. A preparer asks, an approver confirms with OTP (the same person only in a single-user company); the money moves `org_available → org_reserved[series]`; cancelling while the window is open returns it. The window closes on its date (worker), on reaching the target, or by the fund manager; the rule then decides: cancel → every reservation released; issue → a task for the fund manager to confirm issuance (**tokens, disbursement and payouts: next round**). The project company sees the amount raised, never who invested (D16); the company's investments show in «دارایی». |
| S17 | (2026-12-08) **Issuance**: after a close that issues, the fund manager confirms. It needs every investor's digital ID registered on-chain (`WALLETS_NOT_REGISTERED` otherwise). The issue date is the day of confirmation, maturity = issue + duration; both per-unit amounts (investor and company, Jalali day count) and the fund's spread are fixed; the waterfall order is taken from the rate policy. Each reservation becomes an allocation (`org_reserved → series_escrow`); one token per series is deployed by the SeriesFactory (symbol `TP1405001`, the terms hash, maturity, max supply = units) and the units minted to each company's custodial address in batches of 200 — all through the chain outbox. Holdings change only when the chain confirms; the series becomes **active** when the mint is confirmed. |
| S18 | (2026-12-08) **Disbursement**: finance prepares the transfer of everything in escrow to one of the project company's verified accounts; a fund manager who did not prepare it approves; finance sends it through Cobank (the disbursement id is Jibit's track id, the same safe-retry rule as withdrawals); the worker tracks it; completed → `series_escrow → collection_bank`; a failure leaves the money in escrow and a task for finance. |
| S19 | (2026-12-08) **Repayment from the wallet**: the project company pays what is due (principal + return at its rate × units) from its wallet (`org_available → series_repayment`), any time before or after maturity, up to the remaining amount, with OTP. Money reaches the wallet by its own payment ID (D20 is met through the company's deposit ID, not a separate one per series). Reminders at T-30, T-7 and T-1; on the maturity date the series becomes **matured** and finance gets a task. |
| S20 | (2026-12-08) **Payouts**: finance prepares the run, a fund manager who did not prepare it approves. At maturity the run needs the full amount collected (`PARTIAL_COLLECTION`); the fund's spread goes to `fund_revenue_spread`, each holder gets face + return at the investor rate × units in its wallet, the units are burned, the company's credit-limit usage is released → paid_out → (burn confirmed) redeemed → closed. With a shortfall the fund manager may **declare default** (task to compliance to call the guarantees, holders told); recoveries are paid in runs by the cumulative waterfall, pro rata by units, the final run burning the units. Not built: late-payment penalties (P1), a configurable grace period (the fund manager waits or declares default). |
| S21 | (2026-12-08) **Worksheets**: once the letter fits the limit, the company fills the fund's form for its service, step by step (`@tp/domain/worksheets` drives both the form and the server's checks): company and project (or, for a guarantee, the contact and the representative who collects the original), the route's details (prototype goal and upgrade table, pilot equipment and tests, line equipment and economics, production increase, current contracts, leasing / istisna buyer and product, istisna build stages), the cost table P1–P8 for the route (total and own share per line; **requested = Σ from the facility**; P2 kept to one line), target indicators, documents per route (some depend on answers; registration and financial documents come from the case), and the one-page pre-defense summary for routes that have one (drafted from the data). A preparer saves; an **approver sends with OTP**. Sending needs: nothing missing, amount ≤ the signed letter and ≤ the route's cap, a valid limit, and for leasing / istisna the buyer's valid limit. One live request per service until the contract stage. |
| S22 | (2026-12-08) **Review stages**: screening (analyst: pass, return with items, reject with a reason) → project limit check (analyst's Ra × Re, the company never sees them, D3) → visit (a new one, or the company's case visit if at most `visitReuseMonths` old, default 6 — D2) → pre-defense (routes that have one; pass, return, reject) → committee (fund manager: approved amount ≤ request, the collateral it decided, the commitments; the amount is **deducted from the limit**) → Innovation Fund approval when the amount is above the route's free cap → the company **signs the commitments** (OTP; the Jibit signature replaces it, D5) → the contract followed **in person** (D4) → completed. A returned worksheet goes back only after a change. |
| S23 | (2026-12-08) **Leasing and istisna**: the buyer receives the facility. The company enters the buyer's national ID; the buyer's state is shown (not registered → an SMS invitation; registered without a case; case in review; valid limit with its facility ceiling). Sending needs the buyer's valid limit; the project limit check and the committee's deduction run on the **buyer's** limit; the seller's ceiling is shown to the reviewers. |
| S24 | (2026-12-08) The company sees each stage's outcome (visit date or reuse, the committee's amount, collateral, commitments and conditions), never the coefficients; home shows a returned worksheet and commitments to sign as next steps. The fund panel screens for these stages come with phase 4; the API is complete. |
| S25 | (2026-12-08) **Rates per service** are the fund manager's (with OTP, versioned like the rules): the prototyping fee (4%), the profit rate of the other facility routes (20%) and the guarantee's annual fee (2%) — the simulator's starting values. The company sees the rate on each service page («مصوب مدیرعامل صندوق»). The evaluation fee stays in the tariff (Tehran / elsewhere). |
| S26 | (2026-12-08) **Fund panel for the service flow** (phase 4a): the Ghazal inquiries (record what Ghazal shows; open routes with a ceiling each, prefilled from the rules, or decline); the service requests with a «کار من» tab by the stage's role; one request's review screen — the worksheet read-only with its documents (opened in the viewer, logged), the company's (or the buyer's) limit with the coefficients, and the stage's action: screening and pre-defense (pass, return with items per field or document, reject), the limit check (Ra × Re; when the project does not fit, revise or **reject with a reason** — also at the visit), the visit (reuse the case visit if recent, or date and findings), the committee (approved amount, collateral, commitments, conditions), the Innovation Fund's letter, the contract done; the rules and rates page with each one's history. |
| S27 | (2026-12-08) **Consultation** (phase 4b): the company picks a topic (choosing a service, the credit case and documents, investment, other), the kind of meeting (phone, online, at the fund) and a day on the Solar Hijri calendar — from tomorrow up to 60 days, Thursdays, Fridays and official holidays closed — then an hour (9–10, 10–11, 11–12, 14–15, 15–16); one booking per hour and one open booking per company. A task goes to the analysts (the tokenisation officers for investment). The expert who confirms becomes the consultant (with a message to the company); either side may cancel (the fund with a reason); after the day the expert records it as held or missed. A reminder goes the day before. **Holidays**: seeded from the simulator's list (Dey–Esfand 1405) and Nowruz 1406; the super admin, fund manager or credit manager add, rename or delete days and see the bookings on a new holiday. |
| S28 | (2026-12-08) **Letters of the Vice Presidency for Science and Technology** (phase 4c): the analyst or credit manager registers the letter against a national ID (number, date, service, amount, mode, improver and its condition, the scanned letter); the company — registered or registering later — sees it in «معرفی‌نامه‌ی معاونت» and on home; the fund is the agent and takes only its fee. **Fund limit**: the company follows the credit case. **Specified collateral**: the short case (nine documents) sent by the approver with OTP (the directors' Jibit signature replaces it, D5); the fund approves or returns it; no limit check and no deduction from a limit. **Improver**: one Jalali month from the limit's result or from sending the short case; the company names it (name, ID, kind, the signed undertaking); the fund accepts or returns it; past the deadline the letter is **rejected** (job `vp.deadlines`), the company told, and the credit manager gets a task closed only when the fund manager's signature, the notice in «سامانه‌ی خدمت» and its reference are recorded. When ready the company **starts the request**: service and amount from the letter, no request letter, straight to the worksheet; the guideline caps and the Innovation Fund step do not apply. |
| S29 | (2026-12-08, product owner) **Staff administration** (phase 5). Decisions: the **super admin and the fund manager** both administer staff, roles, the matrix, substitutes, chains and rules. A **substitute acts with the absent person's roles** for the period, on the strength of the delegation letter uploaded when the substitution is recorded; every action only the substitution allowed is recorded as *on behalf of* the absent person (the substitute stays the actor, so maker–checker still sees two people). **Separation-of-duty rules are settings**, except the maker–checker rule and the committee meeting date, which stay on. Built: (1) a **permission matrix** of 52 capabilities covering every staff route — each route keeps its built-in roles as the default and the matrix grants or revokes a capability per role (no lock-out: the super admin keeps the administration capability); (2) **custom roles** starting from a role's capabilities; (3) staff with **several roles**, added by mobile; **suspension** (staff access stops, the account stays); (4) **substitutes** with the letter, a period, ended early if needed; (5) **approval chains**: for each workflow step, the role that receives its task and its deadline; overdue tasks are **escalated** to the fund manager's dashboard; (6) **parameters** listed with the roles that own them (from the matrix); (7) separation-of-duty settings: one part of a service request's review per person (on by default), a **second approver** for rules and rates changes (off by default: a proposal, then another owner approves with OTP); conflict-of-interest declarations are listed for the next round. |
| S30 | (2026-12-08) **Phase 6, walk-through**: one command runs the whole browser walk-through on fresh servers (`e2e/run-all.sh`, about 5 minutes); a new staff-pages check opens every menu page and the first item of each list for each staff member. It found pages whose menu item and data disagreed: a **read** route now allows every role that may read anything in its capability (writes keep their exact roles), and the staff directory and notes, company credit limits, the ledger and the second approver's decision got capabilities of their own; pages pick their first tab once the person's permissions are loaded. |
| S11 | Advanced staff administration in this round: users with several roles, substitutes, suspension, a configurable permission matrix, editable approval chains, parameter owners, separation-of-duty rules. |

## 2. Data (migrations `017_service_flow.sql` … `025_staff_admin.sql`)

- `orgs`: `kb_status`, `activity_field`, `province`, `sales_last_year` (rials), `contact_email`, `heard_from`, `crowdfunding_enabled(_by)`.
- `service_rules(version, rules jsonb, note, created_by)` — bands and caps; the built-in default is version 1.
- `service_inquiries` — `kind` first/again, `status` submitted/done/declined, request text, interests, change note, the recorded Ghazal result, `opened {route: {on, max_rials, note}}`, message. One open inquiry per company.
- `service_requests` — service, status `letter → limit → limit_short → worksheet | cancelled`, subject, amount, offered collateral, request number `SR-<Jalali year>-nnnnn`, signer, last limit capacity; one active letter per service. `service_request_events` keeps every move.

- `investment_requests` — request number `IN-<Jalali year>-nnnnn`, title, summary, stage (idea/prototype/pilot/sales/growth), amount, status `submitted → more_docs | scoring | crowdfunding | rejected | withdrawn` (more_docs → submitted; scoring → crowdfunding | rejected | more_docs), the company's reply, the decision note; one open request per company. `investment_request_events` keeps every move.

- `series` (one per application; code, title, summary, `terms` jsonb, terms hash, preparer, sender, publisher ≠ preparer, close result, cancel reason) with `series_events`; `subscriptions` (units, amount, status `pending_approval|reserved|allocated|released|cancelled`, the accepted terms hash, preparer, approver, single-user flag, reservation time, reserve and release journal entries; one live subscription per company per offering).

- Issuance (020): series issue and maturity dates, units, per-unit amounts, waterfall order, series hash, token symbol and address, default fields, notices sent; `holdings`, `unit_movements` (mint/burn, pending until the chain confirms); `disbursements` (prepared → approved → sent → completed | failed | cancelled); `repayments`; `payout_runs` (maturity | default_distribution, final, collected, to fund, to investors, per unit; prepared → approved | cancelled) and `payout_lines`. Chain purposes `create_series`, `mint_batch`, `burn_batch`; ledger kinds `series_escrow`, `series_repayment`.

- Staff administration (025): `custom_roles`, `role_permissions(role, cap, granted)`, `staff_profiles` (suspension), `substitutions` (absent, substitute, period, letter, ended), `workflow_routes(key, role, due_hours)`, `tasks.escalated_at`, `sod_settings`, `param_changes` (pending proposals), `audit_log.on_behalf_of` (in the hash only when set); `staff_roles.role` accepts custom roles.
- VP letters (024): `vp_letters` (national ID, linked org, number, date, service, amount, mode, improver required and note, letter document, status `registered | short_review | short_returned | started | rejected | cancelled`, short-case documents and decision, improver and its status and deadline, the started request, rejection and the notice fields); `service_requests.vp_letter_id`. The `SERVICE_REQUEST` machine allows screening → visit (specified collateral).
- Consultations (023): `consultations` (number `CN-<Jalali year>-nnnnn`, topic, mode, note, date, slot, status `requested → confirmed → done | no_show`, `cancelled` with a reason, the expert, messages, reminder time; unique per open slot and per company); `holidays(date, title)`.
- Rates (022): `service_rates(version, bps jsonb, note, created_by)`; the built-in default is version 1.
- Worksheets (021): `service_requests` gains `worksheet` (jsonb), `worksheet_amount`, submitter, `returned_at`, `issues` [{key, msg, done, stage}], `review` (what each stage recorded), `approved_amount`, `buyer_org_id`, `buyer_invited_at`, commitments signer, `usage_id`; statuses `submitted … completed | rejected`; one live request per service until `contract`; `limit_usages.source_type` gains `service_request`; `sms_outbox.notification_id` may be empty (the buyer invitation). Service rules may carry `visitReuseMonths`.

State machines `INQUIRY`, `SERVICE_REQUEST` (with the review stages) and `INVESTMENT`; worksheet definitions in `@tp/domain/worksheets`; `DISBURSEMENT`, `PAYOUT_RUN` and the payout plan in `@tp/domain/issuance`; offering terms (validation, units, expected return with the Jalali day count) in `@tp/domain/offerings` are in `@tp/domain/services` with the rules, eligibility, caps and capacity.

## 3. API

Company: `GET services` (catalogue, availability, caps, active request), `GET|PUT org/profile`, `GET|POST service-inquiry`,
`GET|POST service-requests`, `GET|PATCH service-requests/:id`, `POST service-requests/:id/sign` (step-up, idempotent),
`POST service-requests/:id/resolve {reduce|add_property|cancel}`, `GET|POST investment-requests`,
`POST investment-requests/:id/resubmit`, `POST investment-requests/:id/withdraw`. Every POST here that moves state takes an
`Idempotency-Key` (inquiry, letter, sign, resolve, investment requests; on the fund side Ghazal, decision, crowdfunding).

Fund: `GET|PUT admin/service-rules` (credit manager, analyst), `GET admin/service-inquiries`, `GET admin/service-inquiries/:id`
(with the rules guide and the previous result), `POST …/ghazal`, `POST …/decision {open|decline}`, `GET admin/service-requests`,
`POST admin/orgs/:id/crowdfunding` (fund manager), `GET admin/investment-requests(/:id)`,
`POST admin/investment-requests/:id/decision {more_docs|scoring|crowdfunding|rejected}` (tokenisation officer, fund manager;
crowdfunding: fund manager only → `403 FUND_MANAGER_ONLY`). A task goes to the analysts for every inquiry. Notifications:
`service.inquiry_done`, `service.inquiry_declined`, `service.worksheet_open`, `service.limit_short`,
`investment.more_docs|scoring|crowdfunding|rejected`. A task goes to the tokenisation officers for every investment request.

Offerings (S14–S16): `POST admin/applications/:id/committee` (fund manager), `POST admin/applications/:id/series` and
`PATCH admin/series/:id` and `POST admin/series/:id/submit` (tokenisation officer), `POST admin/series/:id/return|publish|close|cancel`
(fund manager), `GET admin/series(/:id)`; company: `GET opportunities(/:code)`, `POST subscriptions/quote`, `POST subscriptions`,
`POST subscriptions/:id/approve` (step-up), `POST subscriptions/:id/cancel`, `GET subscriptions`. Worker job `series.close`
(every 10 minutes). Notifications: `application.committee_approved|rejected`, `offering.published|closed`,
`subscription.approval_needed|released`.

Worksheets (S21–S24): company `GET|PUT service-requests/:id/worksheet`, `POST service-requests/:id/buyer-invite`,
`POST service-requests/:id/submit` (approver, step-up), `POST service-requests/:id/commitments/sign` (step-up); fund
`GET admin/service-requests/:id` (worksheet, review, the company's limit with coefficients, last case visit, seller ceiling),
`POST admin/service-requests/:id/screening|limit-check|visit|predefense` (analyst; visit also technical expert; pre-defense
also credit manager), `…/reject {reason}` at the limit check or the visit (analyst, technical expert, credit manager),
`GET admin/service-requests/:id/files/:docId/view|download` (only documents the worksheet refers to; logged), `…/committee` (fund manager), `…/innov` and `…/complete` (credit manager or fund manager).
Notifications `worksheet.returned|rejected|approved`.

Rates and history (S25): `GET admin/service-rates` (current and history), `PUT admin/service-rates {bps, note}` (fund manager,
step-up), `GET admin/service-rules/history`; `GET services` carries `rates`.

Consultation (S27): company `GET consultations/availability` (each day from tomorrow: closed and why, or the free hours;
the holidays), `GET|POST consultations`, `POST consultations/:id/cancel`; fund `GET admin/consultations`,
`POST admin/consultations/:id/confirm|cancel|close {done|no_show}`, `GET admin/holidays`, `PUT|DELETE admin/holidays/:date`
(super admin, fund manager, credit manager). Job `consultations.remind` (hourly). Notifications `consultation.confirmed|cancelled|
cancelled_by_company|reminder`.

VP letters (S28): fund `POST admin/vp-letters/upload-url|upload-complete`, `POST admin/vp-letters` (analyst, credit manager),
`GET admin/vp-letters(/:id)`, `POST admin/vp-letters/:id/short|improver {decision, note}`, `…/cancel {reason}`,
`…/notice {signed, sent, ref}` (also fund manager), `GET admin/vp-letters/:id/files/:docId/view|download`; company
`GET vp-letters`, `GET vp-letters/:id/letter/view|download`, `PUT vp-letters/:id/short {docs}`, `POST vp-letters/:id/short/submit`
(approver, step-up), `POST vp-letters/:id/improver`, `POST vp-letters/:id/start`. Job `vp.deadlines` (hourly). Notifications
`vp.registered|short_returned|short_approved|improver_accepted|improver_returned|improver_due|rejected|cancelled`.

Issuance and payouts (S17–S20): `POST admin/series/:id/issue` (fund manager), `POST admin/series/:id/disbursements` (finance),
`POST admin/disbursements/:id/approve` (fund manager) `|send` (finance) `|cancel`, `POST admin/series/:id/payout-runs` (finance),
`POST admin/payout-runs/:id/approve` (fund manager) `|cancel`, `POST admin/series/:id/default` (fund manager); `GET admin/series/:id`
carries `issuance` (dates, per-unit amounts, escrow and repayment balances, disbursements, runs with lines, chain transactions,
holders). Company: `GET obligations`, `POST obligations/:code/repay` (step-up), `GET portfolio` (holdings, units being minted,
payouts). Jobs: `disbursements.poll` (2 min), `series.maturity` (hourly). Notifications: `series.issued|units_issued|repayment_due|
defaulted|defaulted_company`, `disbursement.completed`, `payout.credited`. Setting: `SERIES_FACTORY_ADDRESS`.

Staff administration (S29): `GET me/access` (capabilities, own roles, whom I substitute for today), `GET admin/access`
(roles, matrix, staff, substitutions, chains, rules, parameters), `POST admin/access/staff`, `PUT admin/access/staff/:userId/roles`,
`POST admin/access/staff/:userId/suspend|reactivate`, `PUT admin/access/permissions {role, cap, granted|null}`,
`POST admin/access/roles {title, based_on}`, `POST admin/access/substitutions/upload-url|upload-complete`,
`POST admin/access/substitutions`, `POST admin/access/substitutions/:id/end`, `GET admin/access/substitutions/:id/letter`,
`PUT admin/access/chains/:key {role, hours}`, `PUT admin/access/sod/:key {enabled}` (super admin, fund manager); `GET admin/param-changes`,
`POST admin/param-changes/:id/decision {approve}` (the parameter's other owner, step-up). With the second-approver rule on,
`PUT admin/service-rules|service-rates` answer `{pending, change_id}`.

## 4. Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Domain rules and machines; inquiry, rules, letter, limit check, case gate, crowdfunding gate (API + tests) | **done** (2026-12-07) |
| 2 | Company app: home v2, service hub and pages, inquiry, letter, assets tab, registration facts; investment requests (API + page) | **done** (2026-12-07) |
| 2b | Crowdfunding from the investment request; committee step; offering terms and publishing; investment opportunities and subscriptions from the wallet (S14–S16); staff screens for investment requests, committee, terms and offerings | **done** (2026-12-08) |
| 2c | Issuance (token deployment and minting through the outbox), disbursement to the project company, repayment from the wallet, maturity payouts, default and recovery runs (S17–S20) | **done** (2026-12-08) |
| 3 | Worksheets per route (the fund's forms), the guarantee form, leasing/istisna buyer limit, submission and the review stages to the contract (API + company screens) | **done** (2026-12-08) |
| 4a | Fund panel: inquiries, rules, rates, the worksheet review screens (screening, limit check, visit reuse, pre-defense, committee result and commitments, Innovation Fund, contract); investment decisions were built in 2b (S25–S26) | **done** (2026-12-08) |
| 4b | Consultation: booking on the Solar Hijri calendar, the fund's confirmation, holidays (S27) | **done** (2026-12-08) |
| 4c | VP letters (Vice Presidency for Science and Technology) and improver tasks (S28) | **done** (2026-12-08) |
| 5a | Staff administration API (S29): matrix over every staff route, custom roles, suspension, substitutes, chains and escalation, separation-of-duty settings, second approver for parameters | **done** (2026-12-08) |
| 5b | Staff administration screens; the staff app's menu and buttons from the capabilities (S29) | **done** (2026-12-08) |
| 6a | Browser walk-through: one command on fresh servers, staff pages for every role (S30) | **done** (2026-12-08) |
| 6b | Documents: the plan brought to its as-built state, an illustrated guide for companies and fund staff | **done** (2026-12-08) |

### Company app (phase 2)

| Route | Screen |
|---|---|
| `/` | Home v2: one next step (KYB, a returned case, a short limit, the case to complete, a worksheet, an unsigned letter), four tiles, up to three requests in progress, help links |
| `/services` | Facilities hub: the journey tracker, the Ghazal inquiry button or its state, the seven routes by need with availability and cap |
| `/services/[service]` | A service (seven routes and `guarantee`): what it is for, availability, cap, steps, documents later asked for, «شروع نامه‌ی درخواست» |
| `/services/inquiry` | Ask for the Ghazal review, see the result per route, ask again (12 months, or sooner with what changed) |
| `/services/requests/[id]` | The letter (subject, amount in toman, offered collateral, preview, sign with OTP), then its state, the short-limit options and the history; then the **worksheet** wizard (steps per service, save, items to fix, review and send with OTP) and, once sent, the review tracker, the committee's decision and signing the commitments |
| `/services/invest` | «جذب سرمایه» — investment requests: introduce a project, answer «more documents», withdraw, see the outcome |
| `/services/consult`, `/services/vp`, `/services/faq` | Consultation (topic, kind of meeting, the Solar Hijri calendar and the hour; the booking, its state and the fund's message; S27), the VP letters (the letter, the short case with OTP, the improver, starting the request; S28), frequent questions with the current rule numbers |
| `/requests` | Every service request, newest first |
| `/account` | Company facts (sales, knowledge-based status, province, field, email, how they heard) — also a step of onboarding after the purpose |
| `/wallet` | «دارایی»: balance, deposit, withdrawal, statement, and the company's investments (subscriptions) |
| `/financing` | Also the company's **repayments** (S19): due at maturity, repaid, remaining, the disbursement's state, pay from the wallet with OTP |
| `/opportunities`, `/opportunities/[code]` | Investment opportunities: open and past offerings with progress; one offering's terms, expected return, subscribe (units, quote, terms and risk accepted), approve with OTP, cancel |

Bottom navigation: خانه · درخواست‌ها (also covers services, case, limit, crowdfunding) · دارایی (also opportunities) · حساب.
Home: the investment tile is «جذب سرمایه»; a card below the tiles leads to «فرصت‌های سرمایه‌گذاری»; a subscription waiting
for the approver is a next step.

### Fund panel (phase 4a)

| Route | Screen | Roles |
|---|---|---|
| `/inquiries`, `/inquiries/[id]` | Ghazal inquiries by state; one inquiry: the company's request, Ghazal recorded by hand, the routes to open with ceilings (billion toman, prefilled from the rules; routes the rules exclude are locked) and the message, or decline | analyst, credit manager (fund manager, auditor read) |
| `/service-requests`, `/service-requests/[id]` | Requests: «کار من», in review, commitments and contract, with the company, closed; one request: letter and worksheet, the limit, the stage's action, items to fix, each stage's result, history | by stage (analyst · technical expert · credit manager · fund manager) |
| `/vp-letters`, `/vp-letters/[id]` | VP letters: what needs the fund, in progress, all, register a new one; one letter: the letter, the path, the short case and the improver to approve or return, the rejection notice, cancel | analyst, credit manager (fund manager, compliance, auditor read) |
| `/access` | Staff administration (S29): staff with several roles, add by mobile, suspend; the permission matrix with custom roles (changed cells marked); substitutes with the delegation letter; chains (role and deadline per step, back to default); parameters with their owners; separation-of-duty rules. The menu and the pages' buttons follow the person's capabilities; a substitute sees whom they stand in for; an escalated task is marked on the dashboard; a rules or rates change waiting for a second approver shows on «قواعد و نرخ خدمات» | super admin, fund manager |
| `/consultations` | Consultations waiting, upcoming, past; confirm (you become the consultant), cancel with a reason, held or missed; holidays (add, rename, delete; bookings on a new holiday are shown) | experts; holidays: super admin, fund manager, credit manager |
| `/service-rules` | Rules (bands, excluded routes, caps, visit reuse months) and rates (per service, with OTP), each with its history | rules: analyst, credit manager; rates: fund manager |

### Fund panel (phase 2b)

`/investments` (investment requests and the four decisions), `/applications` (tabs: screening, limit, with the company,
committee, terms and publishing; the application page carries the committee decision for the fund manager and the terms
form for the tokenisation officer), `/series`, `/series/[id]` (terms, subscriptions with company names, history; edit and send;
return, publish, close, withdraw; after the close: confirm issuance, the chain transactions and holders, the disbursement
(prepare, approve, send, cancel), repayment and escrow balances, payout runs (prepare, approve, cancel; final run for a
default) and declaring default). «دارایی» › «سرمایه‌گذاری‌ها» in the company app shows the units held, units being minted,
open subscriptions and payouts received. `/financing`
now shows the credit case and the crowdfunding applications; `/applications/new` explains that crowdfunding waits for the
fund until `crowdfunding_enabled`.

## 5. Open points

- Jibit digital signature API (waiting on the ticket): it replaces the OTP for the letter, the worksheet, the commitments and the VP short case (D5).
- For the fund to check: the seeded holiday dates (lunar holidays may move a day), the rates' starting values, and whether a consultation hour can take more than one company (today one per hour).
- Conflict-of-interest declarations (staff who hold a stake in a company): listed as a separation-of-duty rule for the next round.
- Late-payment penalties and a configurable grace period after maturity (S20).
- A few checks are still tied to role names rather than the matrix: crowdfunding selection (fund manager), the credit manager carrying every analyst permission; display-only details on the case and application pages.
