# 09 — Service flow: choosing a service and asking for it (v0.2)

_Status: approved by the product owner on 2026-12-07 (simulator «service-request-simulator-redesign.html»), development started · Owner: Salman Khajeh_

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
| S11 | Advanced staff administration in this round: users with several roles, substitutes, suspension, a configurable permission matrix, editable approval chains, parameter owners, separation-of-duty rules. |

## 2. Data (migrations `017_service_flow.sql`, `018_investment_requests.sql`)

- `orgs`: `kb_status`, `activity_field`, `province`, `sales_last_year` (rials), `contact_email`, `heard_from`, `crowdfunding_enabled(_by)`.
- `service_rules(version, rules jsonb, note, created_by)` — bands and caps; the built-in default is version 1.
- `service_inquiries` — `kind` first/again, `status` submitted/done/declined, request text, interests, change note, the recorded Ghazal result, `opened {route: {on, max_rials, note}}`, message. One open inquiry per company.
- `service_requests` — service, status `letter → limit → limit_short → worksheet | cancelled`, subject, amount, offered collateral, request number `SR-<Jalali year>-nnnnn`, signer, last limit capacity; one active letter per service. `service_request_events` keeps every move.

- `investment_requests` — request number `IN-<Jalali year>-nnnnn`, title, summary, stage (idea/prototype/pilot/sales/growth), amount, status `submitted → more_docs | scoring | crowdfunding | rejected | withdrawn` (more_docs → submitted; scoring → crowdfunding | rejected | more_docs), the company's reply, the decision note; one open request per company. `investment_request_events` keeps every move.

State machines `INQUIRY`, `SERVICE_REQUEST` and `INVESTMENT` are in `@tp/domain/services` with the rules, eligibility, caps and capacity.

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

## 4. Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Domain rules and machines; inquiry, rules, letter, limit check, case gate, crowdfunding gate (API + tests) | **done** (2026-12-07) |
| 2 | Company app: home v2, service hub and pages, inquiry, letter, assets tab, registration facts; investment requests (API + page) | **done** (2026-12-07) |
| 3 | Worksheets per route (the fund's forms), the guarantee form, leasing/istisna buyer limit | |
| 4 | Fund panel: inquiries, rules, rates, request review and project visit, committee result and commitments, investment decisions, VP letters and improver tasks, consultation calendar and holidays | |
| 5 | Advanced staff administration (S11): permission matrix, chains, substitutes, separation of duties — replaces the hard-coded role checks | |
| 6 | Browser walk-through and documents | |

### Company app (phase 2)

| Route | Screen |
|---|---|
| `/` | Home v2: one next step (KYB, a returned case, a short limit, the case to complete, a worksheet, an unsigned letter), four tiles, up to three requests in progress, help links |
| `/services` | Facilities hub: the journey tracker, the Ghazal inquiry button or its state, the seven routes by need with availability and cap |
| `/services/[service]` | A service (seven routes and `guarantee`): what it is for, availability, cap, steps, documents later asked for, «شروع نامه‌ی درخواست» |
| `/services/inquiry` | Ask for the Ghazal review, see the result per route, ask again (12 months, or sooner with what changed) |
| `/services/requests/[id]` | The letter (subject, amount in toman, offered collateral, preview, sign with OTP), then its state, the short-limit options and the history |
| `/services/invest` | Investment requests: introduce a project, answer «more documents», withdraw, see the outcome |
| `/services/consult`, `/services/vp`, `/services/faq` | Consultation (booking arrives with the fund's calendar in phase 4), the VP letter route, frequent questions with the current rule numbers |
| `/requests` | Every service request, newest first |
| `/account` | Company facts (sales, knowledge-based status, province, field, email, how they heard) — also a step of onboarding after the purpose |
| `/wallet` | «دارایی»: balance, deposit, withdrawal, statement, and the company's investments |

Bottom navigation: خانه · درخواست‌ها (also covers services, case, limit, crowdfunding) · دارایی · حساب. `/financing`
now shows the credit case and the crowdfunding applications; `/applications/new` explains that crowdfunding waits for the
fund until `crowdfunding_enabled`.

## 5. Open points

- Jibit digital signature API (waiting on the ticket).
