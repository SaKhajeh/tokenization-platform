# 09 — Service flow: choosing a service and asking for it (v0.1)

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
| S6 | **A case opens only for a reason**: a signed letter (or the fund opening crowdfunding; later the investment and VP routes). Choosing "financing" at registration no longer opens it. |
| S7 | **Letter against the limit**: with a valid limit the letter is checked at once; otherwise it waits and is checked when the limit is released or adjusted. Capacity: a facility uses the facility ceiling of the class (cheque, or first-degree mortgage when property is offered); a guarantee uses what is left of the limit, scaled to the class. Fits → the **worksheet** opens; short → the company chooses: reduce to the capacity, add property (when that suffices), ask for a limit review, or cancel. The company never sees the usage method (D3). |
| S8 | **Tokenised financing (the old application wizard)** is opened per company by the fund manager after an investment review (crowdfunding). Without it, `POST applications` answers `403 CROWDFUNDING_NOT_OPEN`. |
| S9 | After the committee the company sees what to bring, signs the commitments digitally, and the fund's staff follow the contract up **in person** (D4). |
| S10 | Home (design v2): one next step, four choices (facilities, guarantee, investment, consultation), requests in progress, help. Wallet and holdings move to the **assets** tab, which also shows the company's investments. |
| S12 | (2026-12-07) The case's own free-text request letter is **no longer needed**: the signed service letter replaces it (the `letter_missing` blocker and the case screen's letter card are removed; the old endpoints stay for compatibility). The > 70 bn toman band **also closes the guarantee** (confirmed). |
| S11 | Advanced staff administration in this round: users with several roles, substitutes, suspension, a configurable permission matrix, editable approval chains, parameter owners, separation-of-duty rules. |

## 2. Data (migration `017_service_flow.sql`)

- `orgs`: `kb_status`, `activity_field`, `province`, `sales_last_year` (rials), `contact_email`, `heard_from`, `crowdfunding_enabled(_by)`.
- `service_rules(version, rules jsonb, note, created_by)` — bands and caps; the built-in default is version 1.
- `service_inquiries` — `kind` first/again, `status` submitted/done/declined, request text, interests, change note, the recorded Ghazal result, `opened {route: {on, max_rials, note}}`, message. One open inquiry per company.
- `service_requests` — service, status `letter → limit → limit_short → worksheet | cancelled`, subject, amount, offered collateral, request number `SR-yyyy-nnnnn`, signer, last limit capacity; one active letter per service. `service_request_events` keeps every move.

State machines `INQUIRY` and `SERVICE_REQUEST` are in `@tp/domain/services` with the rules, eligibility, caps and capacity.

## 3. API

Company: `GET services` (catalogue, availability, caps, active request), `GET|PUT org/profile`, `GET|POST service-inquiry`,
`GET|POST service-requests`, `GET|PATCH service-requests/:id`, `POST service-requests/:id/sign` (step-up, idempotent),
`POST service-requests/:id/resolve {reduce|add_property|cancel}`.

Fund: `GET|PUT admin/service-rules` (credit manager, analyst), `GET admin/service-inquiries`, `GET admin/service-inquiries/:id`
(with the rules guide and the previous result), `POST …/ghazal`, `POST …/decision {open|decline}`, `GET admin/service-requests`,
`POST admin/orgs/:id/crowdfunding` (fund manager). A task goes to the analysts for every inquiry. Notifications:
`service.inquiry_done`, `service.inquiry_declined`, `service.worksheet_open`, `service.limit_short`.

## 4. Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Domain rules and machines; inquiry, rules, letter, limit check, case gate, crowdfunding gate (API + tests) | **done** (2026-12-07) |
| 2 | Company app: home v2, service hub and pages, inquiry, letter, assets tab, registration facts | next |
| 3 | Worksheets per route (the fund's forms), the guarantee form, leasing/istisna buyer limit | |
| 4 | Fund panel: inquiries, rules, rates, request review and project visit, committee result and commitments, investment decisions, VP letters and improver tasks, consultation calendar and holidays | |
| 5 | Advanced staff administration (S11): permission matrix, chains, substitutes, separation of duties — replaces the hard-coded role checks | |
| 6 | Browser walk-through and documents | |

## 5. Open points

- Jibit digital signature API (waiting on the ticket).
