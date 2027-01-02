# 10 — Services and contracts: families, contract builder, signing, payment (v0.1)

_Status: approved for build by the product owner on 2026-12-21 (demo «دموی خدمات و قراردادها», `docs/demo-services/`) · Owner: Salman Khajeh_

This document extends doc 09 (the service flow as built on 2026-12-07 → 08). Doc 09 takes a company from choosing a
service to the committee. This one regroups the services into families and adds the missing services (internal
facilities, debt purchase, multiple guarantees). It replaces the end of the flow, after the committee, with real
contracts: the staff fill each contract from the fund's templates and it is approved, signed digitally and in person,
activated and paid. The demo the product owner approved is the reference for every screen.

## 1. Decisions

The product owner's decisions on the redesign (2026-12-15 → 21) and the answers to the conflicts with doc 09
(2026-12-21):

| # | Decision |
|---|---|
| C1 | **Six service families.** (1) Innovation and Prosperity Fund credit line (خط اعتباری صندوق نوآوری و شکوفایی): **the seven doc 09 routes**, behind the Ghazal inquiry, sales bands and caps as today, and **knowledge-based companies only** (from Ghazal). Every credit-line contract is a **jo'ale**; prototyping (نمونه‌سازی) is **qard al-hasan**. (2) Facilities with a **VP letter**: jo'ale or qard al-hasan, with or without a guarantor, as the letter says; the staff register the letter (doc 09 S28), never the company. (3) **Internal facilities** of the fund: jo'ale, civil partnership, instalment sale or qard al-hasan, numbers set per company by the committee. (4) **Debt purchase** (خرید دین). (5) **Guarantee**, single or multiple under a ceiling. (6) **Crowdfunding** (investment request path, doc 09 S13–S20), whose contract is a jo'ale with flexible repayment: the internal jo'ale template is used until a crowdfunding template is supplied. The credit line comes first in the list. Labels such as «برای همه» are not shown; only the knowledge-based condition is. |
| C2 | **The credit limit comes first.** A company without a valid limit is sent to its credit case: the signed letter opens the case and waits at `limit`, as built (doc 09 S6–S7). Debt purchase and internal facilities enter the same way. A VP letter with specified collateral needs no limit (doc 09 S28). |
| C3 | **Internal facilities** start with the request letter and one **general worksheet** (company and project, cost table, documents), like the working-capital form. There is no Ghazal inquiry, no sales band and no Innovation Fund cap. |
| C4 | **The review chain stays up to the committee** (screening → limit check → visit → pre-defense → committee → Innovation Fund). After it, a new tail replaces «sign commitments → contract in person»: **contract builder → credit manager's approval → digital signature → time slots → signing in person and collateral handover → activation (multiple-use contracts only) → payment** (or deposit, fee and issue for a guarantee). Requests already at `commitments` or `contract` finish the old way. |
| C5 | **Committee** (fund manager, as today) also records, per company: the contract type (internal: four; credit line: by route; VP: from the letter; guarantee: single or multiple), the numbers of each contract (they are **locked** in the contract), the collateral per contract (cheque, promissory note, guarantor, property, gold, bank guarantee, cash deposit — open list), and for a **trusted company** a «قرارداد دفعات». |
| C6 | **«قرارداد دفعات» (multiple-use contract, the framework).** Two kinds: financial services many times (`fs`, the «قرارداد خدمات مالی»), and guarantees many times (`gm`). Guarantors and collateral are taken once; each later service needs only the request form and its own contract. Its ceiling may not exceed the credit limit; **every drawdown reduces both**. After signing in person, **management (the fund manager) activates it**; until then nothing is drawn from it. |
| C7 | **Contract builder.** Each contract is filled from the fund's anonymized Word templates. Values come from:
- the system (number, date);
- the fund's settings (identity, arbitrator);
- the company's registration;
- the request;
- the committee (locked);
- calculation (amounts in words, instalment and cheque tables).

The **credit expert** fills the rest (guarantors, collateral details) and saves numbered versions. Each version is stored as a **filled Word file** in the company's documents, viewable and printable. The **credit manager** approves (a different person) or returns it with a note. |
| C8 | **Signing.** Digital first: the company's signatory confirms each contract with an SMS code («تأیید با رمز پیامکی»; since 2026-12-28 never called a digital signature. The signing in person is the legal one, so Jibit's digital contract is not used — the product owner's decision, replacing doc 09 D5). Then the credit expert proposes **two to four time slots** (working days, not holidays) and the company picks one or asks for others; since 2026-12-28 the crowdfunding contract too. The expert records the signing in person and the collateral received; the registers then show them. |
| C9 | **Debt purchase** (any company with a limit). Its steps are:
1. Request letter.
2. Limit check: the cheques' **face value** comes off the **facility ceiling, cheque class**.
3. Scoring: the expert proposes a ceiling, the longest time to maturity (≤ 6 months) and how long the terms are valid.
4. Committee.
5. The fund manager sets the **monthly rate**.
6. The company uploads each cheque's image and details.
7. The expert approves each cheque, returns it for a fix with a reason, or leaves it out.
8. Contract, then payout.

Price = face − face × rate × days ÷ 30 (the demo's formula, until the fund changes it). |
| C10 | **Payment** of the debt-purchase price and of a facility's first stage goes through **Jibit Cobank**, like disbursements today: the finance officer prepares the order to a verified account of the company, a **finance manager** (new role «مدیر مالی»; the fund manager may also approve) approves, and the finance officer sends it; the worker tracks it; the company gets the receipt with the track id. The money comes from the fund organisation's wallet (`org_available → org_withdrawal_hold → collection_bank`). |
| C11 | **Guarantee.** The committee chooses single or multiple (ceiling ≤ limit). After the contract the company pays the **deposit** (10%, or 20% instead of the fee) and the **fee** (annual rate, doc 09 S25) **from its wallet with OTP**. The deposit is held for the company until the guarantee is returned. The expert issues the guarantee (number). A later guarantee under an active multiple-use contract skips the letter and the worksheet: request form → check against the ceiling → deposit and fee → issue. |
| C12 | **Notifications.** Every event and every message reaches the company's notification centre, not the home screen. A notice that asks for an action gets a tick «انجام شد» once the company has done it. The centre has three tabs: all, needs action (waiting / done), messages. |
| C13 | **Support.** Tickets as built, with **files in both directions**: the company attaches documents; the staff attach files the company can open. No live chat for now. |
| C14 | **Later payment stages of a facility** (2026-12-26). The contracts make every payment depend on the company's written request, the right spending of the earlier stages, progress confirmed by the fund and enough collateral, and let the fund split or stop the remaining stages. So: request with OTP, report and documents → expert's review (confirm up to the asked amount, or return) → approval by the credit manager or the fund manager, never the same person (or back to the expert) → the same finance steps as C10; the credit manager or fund manager may end the rest, which frees the unpaid part of the limit and of the multiple-use contract. |
| C15 | **Repayment of facilities** (2026-12-26, product owner's answers). By the contracts: equal instalments on the contract's dates; payment-stage delays do not move them; when not everything was paid out, the same instalment and fewer of them; the penalty counts from the due date on the overdue amount. Paid from the wallet with OTP or by the cheques the fund holds; debt purchase always by its cheques. The committee types the fee of the qard loans whose fee is in the instalments. A late payment covers the overdue instalments, then the penalty, then the coming ones (confirmed by the product owner, 2026-12-26); the instalment sale divides it in proportion (its article 12). |
| C16 | **Publishing a crowdfunding offer** waits for the company's contract to be signed in person with its collateral (2026-12-26). |
| C17 | **Problem loans** (2026-12-27). Proposed by the expert or the credit manager, decided by another person with OTP: the credit manager or the fund manager for calling the debt and for new dates, the fund manager alone for forgiving the penalty. The debt is called only as its contract allows; the company sees the reason and the day to pay, and the written notice's date is recorded. New dates take effect when the company accepts with OTP; the penalty until then stays unless it is forgiven. Calling and new dates wait until the payment stages have ended. |
| C18 | **The committee's own instalments** (2026-12-27, product owner's request). Equal; profit or fee every N months with the principal at the end; or any table. Each row is a number of months after the first payment (10 days after the contract) or a fixed date, with an amount; the rows add up to the debt. Only where the contract prints a table: the credit line's text says the instalments are equal, and stays so until its contract changes (C22). The qard texts give one interval, so only amounts may differ there. |
| C19 | **Paid another way** (2026-12-27). Bank transfer, cash, a new facility or another way: finance ticks the instalments or enters an amount, with the date, a reason and a document; the finance manager or the fund manager, never the recorder, confirms with OTP. It counts from its own date, so a penalty after that day disappears. The wallet ledger does not change. The company sees the amount, the date, the way and the reference, not the fund's reason. |
| C20 | **A new facility settling an old debt** (2026-12-27). At any payout, finance chooses another open debt of the same company and the amount; the finance manager approves both together. The new debt is the whole payout; only the rest goes to the bank, and when nothing is left the payout is completed without a transfer. The contract texts are not changed for this (product owner's decision). |
| C21 | **An overdue debt does not stop a company from asking for new services** (2026-12-27, product owner's decision). |
| C22 | **Contract library** (2026-12-27). A type is added by copying one into the service where it will be used, then editing its text here or in Word; it carries its own rules (equal, regular or free instalments, when the debt may be called, the guarantors' consent, how a late payment is divided). Every change is a version prepared by the credit manager and approved by the fund manager; contracts keep the version they were made from. The committee sees the service's default and may pick another approved type of the same service. The system acts on the rules, not on the text. |
| C23 | **One company's text** (2026-12-27). While the contract is a draft, the expert may change, add or remove clauses for that company; the approver sees what differs from the standard text and cannot be someone who changed it; amounts, dates and other values from the committee or the system stay locked. The system follows the type's rules, not the clause. After signing only a signed «الحاقیه» (C25). |
| C24 | **Access** (2026-12-27). A capability gives only what its name says: reading is separate from acting, and two roles' actions are separate. A custom role is a copy of another at one moment; capabilities that come later are offered to the fund for a decision, never given silently. The access page checks that the work can be done with two people and reaches a role that may do it. |
| C25 | **«الحاقیه»** (2026-12-28). A signed contract changes only by an addendum: clauses added, replaced or removed, new instalments for the unpaid debt, or a longer term of a multiple-use contract. Prepared by the expert, approved with OTP by the credit manager or the fund manager who did not work on it, signed with OTP by the company (or declined with a reason), then signed in person by both sides and the guarantors unless the expert says it is not needed; the time is booked as in C8 (two to four times proposed, the company picks one or asks for others). One open addendum per contract; it may be taken back before the company answers. New instalments must equal the unpaid debt when written, when approved and when the company signs, need the guarantors' consent where the contract has no prior one, and count from the company's signature; new dates proposed on the loan (C17) and an addendum's instalments cannot be open together. The system acts on the instalments and the term; a changed clause is text. The ceiling of a multiple-use contract is not changed by an addendum. |
| C26 | **Two separate debts in crowdfunding** (2026-12-29, product owner; replaces the version of 2026-12-28). **(1) Company → fund:** the internal جعاله, private to the two, with the manager's own numbers and instalment table (C18; months only). The manager may choose another type of the library that fits this family; the family's default is offered first. Because the company gets the money after the offering, a condition (`CROWD_CLAUSE`) is added to its text: the months count from the issue date, the printed dates are estimates, and if less is raised the debt and every instalment shrink in proportion. When the transfer to the company completes, a facility loan opens (`facility_loans.application_id`) and C15, C17, C19 and C25 apply as for an internal facility; the credit limit is freed when that debt is settled. The money is the fund's as it arrives and may be used at once; so is any penalty. **(2) Fund → investors:** «شرایط پذیره‌نویسی», accepted online: the fund itself owes principal and return at maturity, a late company changes nothing, it may use the company's money until then, and it earns the difference. The amount of that income and the company's rate, instalments and collateral are not shown to investors. The text is generated when the terms are sent for publication, is part of `terms_hash` and does not change afterwards. **What must stay in the fund's wallet:** for each maturity, everything owed to investors up to that day minus the company instalments still to come by that day (overdue ones do not count); the largest of these. Example: 10 billion lent for 17 in four payments (3 × 1.75, then 11.75) and 14.5 owed to investors: after three payments 5.25 has arrived, 2.75 must stay and 2.5 is free. Finance is warned 30, 7 and 1 days ahead if the wallet is short; nothing blocks the fund from spending it. The fund's lawyer approves the fixed sentences before real use. |
| C27 | **Ending a request before the payment** (2026-12-29, product owner). **The company** (admin or approver, reason, OTP) may decline until it signs the contract (`COMPANY_MAY_END`). **The fund** may end it from the improver stage up to the first payment, a deposit not yet issued included (`FUND_MAY_END`), but not while a payment is under way: the analyst or credit manager proposes with a reason the company will read, and another person approves (credit manager; the fund manager when the credit manager proposed). Ending cancels the request and its contract, frees the limit, gives back a guarantee's deposit **and fee** by a reversal in the ledger, and gives the expert a task to return the collateral received. A multiple-use contract made for the request is cancelled only if it was not yet active. |
| C28 | **After a cancelled offering** (2026-12-29, product owner). The application becomes `offering_failed`; its limit stays used. The fund manager chooses **a new offering** (back to the terms; the company's signed contract stays) or **the end** (`closed`: contract cancelled, limit freed, collateral back; by `CROWD_CLAUSE` the company owes nothing). The end is also possible after the committee when no offering was prepared. **Ceiling:** crowdfunding is always a facility; see C29. |
| C29 | **One facility ceiling for everything lent** (2026-12-30, product owner). Every facility a company has in use — the seven routes, internal facilities, debt purchase, facilities from before the platform and crowdfunding — comes off its facility ceiling, whichever new facility it asks for. For leasing and istisna the buyer's ceiling counts. It is checked at the letter, at the limit check and **again when the committee approves** (guarantees too), so two requests under review cannot both be approved over the ceiling. What stays in use falls with the debt (C30). A letter stopped at `limit_short` goes on by itself (hourly job) when enough is freed. A new facility that settles an old one: C31. |
| C30 | **The limit follows the debt** (2026-12-31, product owner). A facility holds what the company still has to pay, never more than what it was lent, plus what is approved and not paid out yet. So profit is paid before anything is freed, penalties never count, and with "profit first, principal at the end" the limit is freed only with the principal. The same amount counts for the facility ceiling and the overall limit; crowdfunding holds the amount raised; a debt purchase falls with each collected cheque. A guarantee holds its full amount until it is returned, and the ceiling of a multiple-use contract is still freed only when the facility is settled (it is the contract's own ceiling). A facility from before the platform, entered by hand, changes by hand. The approved amount stays on record (`amount_rials`), what was repaid stands beside it (`repaid_rials`). |
| C31 | **A new facility that settles an old one** (2026-12-31, product owner). Until the committee decides, the expert marks the request «برای تسویه‌ی تسهیلات قبلی» with the older facility and the amount. What that payment will free of the limit is then not counted against the new one, at the letter, the limit check and the committee (recalculated each time, with penalties). A letter stopped by the limit goes on at once when it fits; when a company with an open facility is stopped, the expert gets the task `request.settles`. **In return** every payout must first settle the marked amount before any money goes to the company. One old debt is promised to one open request. Not for guarantees, debt purchase, or leasing and istisna (the buyer's limit). The company sees the mark. |
| C32 | **The fund's bank accounts** (2027-01-02, product owner). The fund has several accounts, each with a use: it **receives** deposits, **pays** out, or both; one is the main account for each use. An account with neither use is an account of the fund outside the platform: money from it goes to the fund's wallet, and money can be sent to it. The finance officer adds an account (Jibit: active, in the fund's name — a name that differs is shown, not refused — and, for a use on the platform, connected in Jibit's panel) or changes one; the **fund manager** approves with an SMS code. A main account stays until another takes its place, and an account with money in it is not closed. Deposits are read from every account; a payment leaves from the main account, or from the fullest one that has enough. The account of the server settings (`COLLECTION_IBAN`) becomes the first one; afterwards the panel decides. The balance at the bank is read about once a day and on demand, beside the books. |
| C33 | **The fund's wallet** (2027-01-02, product owner). One page «کیف پول و حساب‌های صندوق»: what belongs to the fund (money to spend, held, fee income, VAT, the platform's share), what it keeps for others (companies, investors, deposits), and where it is. The finance officer prepares, the **finance manager or the fund manager** approves with an SMS code (never the preparer), the officer sends. Kinds: a payment to someone else (any person or company; the owner's name is asked from the bank; a reason and a **document** are required, except to an account of the fund); between two accounts of the fund (in transit until the other account shows it); fee income moved to the wallet; and what the bank did by itself (profit, fees), recorded with a document. A payment that leaves less than what must stay for investors (C26) is warned about, not blocked. Every movement is listed with the balance after it, searched, and downloaded as a table. A deposit nobody is known for can be given to the fund's wallet. |

## 2. Data (migrations `026_service_families.sql` — the two new services, the new statuses and the live-request index — and `027_contracts.sql` — the rest)

- `service_requests`:
  - service gains `internal` and `debt`;
  - debt terms: `debt` jsonb (ceiling, max months, valid to, rate);
  - signing slots: `slots` jsonb, `slot_chosen`, `slot_at`;
  - the in-person record: `in_person_by`, `in_person_at`, `received` jsonb;
  - `framework_id` (the drawdown's contract).
- `contract_settings(version, data jsonb, note, created_by)`: the fund's identity and arbitrator for the templates, the default rates (daily penalty, late damages, deposit 10%, deposit instead of fee 20%). Versioned like the rates.
- `contracts`:
  - links: org, request (or crowdfunding application);
  - template id and version, and `terms` (debt price, deposit, fee, due date) frozen when it leaves the draft (migration 028);
  - number `CT-<Jalali year>-nnnnn`;
  - status `draft → review → published → signed → final`, with `review → draft` for a return;
  - committee values (locked) and the expert's values;
  - preparer, approver (≠ preparer), return note, digital signer, in-person record.
- `contract_versions(contract_id, version, values, document_id, created_by)`: every saved version, with its Word file in `documents`.
- `frameworks` («قرارداد دفعات»): kind `services | guarantee`, ceiling, valid to, contract, status `pending → signed → active → closed`, activated by. `framework_draws(framework_id, request_id, amount, released_at)`.
- `debt_cheques`: request, issuer, bank, sayad number, due date, face amount, image documents, status `draft | sent | ok | fix | out | collected | bounced`, reason, reviewer.
- `collateral_receipts`: request, contract, type, amount or quantity, note, received by and when, status `held | returned`.
- `service_payouts`: request, amount, verified account and IBAN, purpose `debt_price | facility_first`, status `prepared → approved → sent → completed | failed | cancelled`, preparer, approver (≠ preparer), sender, Jibit state, hold, send and fail entries.
- `payment_stages` (migrations 029–030): request, seq (from 2), amount asked, spent, progress, report, documents, status `submitted → returned | confirmed → approved → paid | closed`, approved amount, confirmed progress, reviewer; `service_payouts.stage_id`, purpose `facility_stage`; `service_requests.stages_closed`.
- `contract_texts` (migration 035): one company's Word file and who changed it; `contracts.text_revision` and the revision each version was made from. `capability_log`: when a capability first appeared.
- `contract_types` (migration 034): id, base family, built-in, retired. `contract_type_versions`: title, Word file (null = the shipped one), rules, what it was compared to, revision, everyone who changed it, status `draft → review → approved | draft | cancelled`. `contract_type_defaults`: slot → type. `contracts.template` + `template_version` point to a version; `contracts.title` is its title.
- `contracts.plan` (migration 033): the committee's own instalments `[{month | due, amount}]`, or null for equal ones.
- `outside_payments` (033): amount, day, way `facility | transfer | cash | other`, reference, reason, document, status `recorded → confirmed | rejected | cancelled`, recorder, decider (never the same). `facility_repayments.method` also takes `outside` (with `outside_id`) and `facility` (with `payout_id`).
- `service_payouts.settle_request_id`, `settle_amount` (033): the old debt a payout settles; the account may be empty only when that is the whole payout.
- `loan_actions` (migration 032): kind call / reschedule / waive, payload, status `proposed → offered → done | rejected | declined | cancelled`, proposer, decider (never the same), effective day, written notice.
- `facility_loans`, `instalment_cheques`, `facility_repayments` (migration 031); `debt_cheques.outcome_on`, `outcome_by`.
- `guarantees`: request, framework, kind, amount, beneficiary, due date, deposit and fee and their entries, guarantee number, issued by, status `pending_payment → paid → issued → returned`.
- `vp_letters`: `contract_type` (jo'ale / qard) and `with_guarantor`.
- `notifications`: `action_key`, `done_at`.
- `ticket_messages`: `document_ids`.
- Staff role `finance_manager`.
- Ledger kind `org_guarantee_deposit` (org, credit).

- `contract_addenda` (migration 036): the contract, number, title, the fund's reason, `clauses` (what is added, replaced or removed, with the quoted text), `items` (new instalments), `valid_to`, `in_person`, status `draft → review → published → signed → final`, or `declined` / `cancelled`; who wrote, approved, signed and closed it; the text as approved and its Word file. `loan_actions.addendum_id` links the instalments that came from one.

## 3. State (`SERVICE_REQUEST`, additions)

```
letter | limit | limit_short ─▶ worksheet (facility, guarantee) | debt_scoring (debt)
debt_scoring ─▶ committee | rejected
committee ─▶ innov | contract_draft | debt_rate | rejected        (commitments: older requests only)
innov ─▶ contract_draft | rejected
debt_rate ─▶ cheques ─▶ cheque_review ─▶ cheques | contract_draft | rejected
contract_draft ─▶ contract_review ─▶ contract_draft | signing
signing ─▶ slots ─▶ slot_pick ─▶ in_person | slots
in_person ─▶ activation | payout | deposit
activation ─▶ payout | deposit | completed
payout ─▶ stages | completed   deposit ─▶ issue ─▶ completed
stages ─▶ stage_review ─▶ stage_approval | stages | completed ─ stage_approval ─▶ payout | stage_review | completed      stages ─▶ completed (the fund ends the rest)
fw_check (a guarantee under an active multiple-use contract) ─▶ deposit | rejected
```

## 4. Ledger postings (additions to doc 03 §1.6)

| Event | Debit | Credit |
|---|---|---|
| Payout approved (fund pays a company) | org_available (fund org) | org_withdrawal_hold (fund org) |
| Payout transferred (Jibit confirms) | org_withdrawal_hold (fund org) | collection_bank |
| Payout failed or cancelled after approval | org_withdrawal_hold (fund org) | org_available (fund org) |
| Guarantee deposit paid | org_available (company) | org_guarantee_deposit (company) |
| Guarantee fee paid | org_available (company) | fund_revenue_services |
| Facility repaid from the wallet | org_available (company) | org_available (fund org) |
| Guarantee returned (deposit released) | org_guarantee_deposit (company) | org_available (company) |

## 5. Phases

| Phase | Scope | Status |
|---|---|---|
| A | Domain: families, the new kinds and states, contract templates and their fields, amounts in words, the instalment table, debt price, guarantee cost, payout and multiple-use contract machines; the general worksheet for internal facilities; migration 026 | done (01 §6 item 47) |
| B | Templates: the Word files with every blank as a «field», their text for preview, filling a template into a Word file | done (01 §6 item 48) |
| C | API: migration 027, committee additions, contracts and versions, approval and signing, time slots and signing in person, activation, payouts through Cobank, debt purchase, guarantees and deposits, registers, settings, VP letter fields, ticket files, notifications done | done (01 §6 items 49–50; migration 028 freezes a contract's terms and adds the application's contract) |
| D | Company app: services by family, debt purchase and cheques, contracts (view, download, sign), time slot, payment receipt, deposit, the notification centre, ticket files | done (01 §6 item 51) |
| E | Fund panel: committee form, contract builder, contracts and approval, signing in person, activation, debt purchase stages, payouts, guarantees, multiple-use contracts, registers, templates, settings, ticket files | done (01 §6 item 51) |
| F | Browser walk-through of every flow; documents as built | done (01 §6 item 51) |
