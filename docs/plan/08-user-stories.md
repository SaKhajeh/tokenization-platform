# User stories — what the platform supports today

_Version 7 · 2026-12-08 · Based on the code on `feature/service-flow` (master plan v0.43, doc 09 v1.0). Every story has a screen and is
covered by the browser walk-through (`e2e/run-all.sh`). Update this document together with the code (01 §7)._

Three groups use the platform: **companies that invest**, **companies that want the fund's services or financing**, and
**fund staff**. Every company starts with the same onboarding; any verified company may invest in the fund's offerings
and ask for services. The path from a service request to the contract, and the crowdfunding path from an investment
request to payouts at maturity, are built end to end.

```mermaid
flowchart TD
  A[Sign up and log in<br/>OTP, national code] --> B[Register the company<br/>facts: sales, field, province]
  B --> C[Company verification KYB<br/>compliance officer decides]
  C --> D[Digital ID and bank account]
  D --> E[Wallet: deposit, balance, withdraw]
  E --> G[Investment opportunities<br/>subscribe, units, payouts]
  D --> S[Services: Ghazal inquiry, request letter<br/>credit limit, worksheet, review, contract]
  D --> I[Investment request → crowdfunding<br/>offering, issuance, repayment]
  D --> K[Consultation booking · VP letters]
```

## 1. Every company

**Account and login**
- As a new user, I sign up with my mobile number (or email) and a 6-digit code; no password. This browser is remembered as my device.
- As a user, I verify my national code against my mobile (Shahkar) before I can act for a company.
- As a user who belongs to several companies, I switch between them from the header.
- As a user, I see my logged-in devices and sign any of them out.
- Login codes and confirmation codes are throttled separately: confirming an action right after logging in, or two different actions in a row, is never refused.

**Company and team**
- As the first user, I register the company with its 11-digit national ID and become its admin.
- As an admin, I choose what the company does here: invest, get financing, or both. When I choose financing I am told that credit assessment does not mean the fund will grant financing or services.
- As an admin, I invite members (preparer, approver, viewer) by mobile or email with OTP; the code reaches them even if the server crashes right after the invitation. I can revoke an invitation.
- As an admin, I change a member's role, suspend, reactivate or remove them, with OTP.
- With two or more members, money actions need two people: one prepares, the other approves with OTP. A one-person company does both.

**Company verification (KYB)**
- As an admin, I fetch the company's official registry record (Jibit), add contact details, upload the articles of association, the latest gazette and, if I am not a listed director, an introduction letter, and submit with OTP.
- As an admin, I see the status and the reason if the fund asks for more information or rejects it, and submit again.
- Before KYB expires I get reminders; when it expires the digital ID is suspended until I renew, and renewing reinstates it.

**Digital ID, bank, everyday**
- As a verified company, I get a digital ID wallet registered on Polygon automatically.
- As an admin, I add the company's IBAN with OTP: verified at once if the bank's owner matches the company, otherwise checked by compliance. Withdrawals to a new account open after 24 hours.
- As a member, I get in-app and SMS notifications, and see tasks the fund assigns to the company.
- As a member, I open a support ticket with the fund (credit case, financing, payments, technical, other), follow the conversation and close it; the fund answers within one business day.

## 2. Companies that invest

Any verified company except the project's own may invest in the fund's published offerings, from its wallet.
- See its payment ID and the fund's collection IBAN, and transfer money from one of its verified accounts. A matching deposit is credited; a known payment ID with a mismatch is held for compliance; an unknown one is refunded.
- See available, reserved and in-withdrawal balances and a statement («دارایی»).
- Browse **investment opportunities**: open and past offerings with progress, terms, the expected return per unit (Jalali day count) and the risks.
- Subscribe: a preparer chooses the units (within the per-company minimum and maximum), sees the quote and accepts the terms and the risks; an approver confirms with OTP (the same person only in a one-person company). The money is **reserved**; the company may cancel while the window is open and the money returns.
- When the offering closes and the fund issues it, the reservation becomes the company's **units** — minted on-chain to its digital ID; «دارایی» › «سرمایه‌گذاری‌ها» shows units held, units being minted and open subscriptions.
- At maturity (or in recovery runs after a default) the **payout** — face value plus the return at the investor rate — is credited to the wallet and the units are burned; the company is notified.
- Request a withdrawal (preparer), approve it with OTP (approver), or cancel it before the fund takes it on.

## 3. Companies that want the fund's services or financing

**Choosing and asking for a service** (doc 09)

```mermaid
flowchart TD
  H[Home: one next step, four choices] --> F[Facilities: Ghazal inquiry]
  F --> O[The fund opens routes, each with a ceiling]
  H --> G[Guarantee: no inquiry]
  O --> L[Request letter: amount, collateral offered — OTP]
  G --> L
  L --> CL{Valid credit limit?}
  CL -- no --> CC[Credit case → limit]
  CC --> CL
  CL -- fits --> W[Worksheet of the route — approver sends with OTP]
  CL -- short --> R[Reduce, add property, review the limit or cancel]
  W --> RV[Fund: screening, limit check, visit, pre-defense]
  RV -. returned with items .-> W
  RV --> CM[Committee: amount, collateral, commitments]
  CM --> IF[Innovation Fund letter if above the free cap]
  CM --> SG[Company signs the commitments — OTP]
  IF --> SG
  SG --> CT[Contract followed in person → completed]
```

- On **home** I see one next step (KYB, a case to complete, a returned worksheet, commitments to sign, a VP letter step, a repayment due, a subscription to approve…), four choices — facilities, guarantee, investment, consultation — my requests in progress and help.
- For **facilities** (prototype, pre-industrial, industrial, working capital — growth and contract, leasing, istisna) I first ask for the **Ghazal review**; the fund's expert reads Ghazal and opens the routes I may use, each with a ceiling, or tells me why a route is closed. After 12 months, or sooner when my Ghazal record changed, I ask again. The **guarantee** needs no inquiry.
- Each service page shows what it is for, whether it is open to me, the guideline cap, the fund manager's **rate** (fee, profit rate or annual guarantee fee), the steps and the documents.
- I write the **request letter** — subject, amount within the ceiling and the cap, and the kinds of collateral I can offer — and the signatory signs it with OTP. It opens my credit case if I have none.
- With a valid limit the letter is checked at once; otherwise it waits for the limit. If the limit is short I choose: reduce to the capacity, add property, ask for a limit review, or cancel.
- When the limit fits I fill the route's **worksheet** step by step (company and project or the guarantee's contact and representative; the route's details; the cost table P1–P8 — the requested amount is what the fund finances; targets; documents per route; the pre-defense summary drafted from my data). For leasing and istisna I enter the **buyer**; the buyer's state is shown and an SMS invites a buyer who has not registered; sending needs the buyer's valid limit. A preparer saves; an approver sends with OTP.
- I follow the review on a tracker; if items are returned I see each one next to its field or document and send again after changing it. After the committee I see the approved amount, the collateral, the commitments and conditions, and **sign the commitments** with OTP; the contract is then followed in person.
- One live request per service until the contract stage.

**Consultation** — I pick a topic, the kind of meeting (phone, online, at the fund) and a day on the Solar Hijri calendar (from tomorrow; Thursdays, Fridays and official holidays closed), then an hour; the fund confirms with a message, I get a reminder the day before, and I can cancel.

**VP letters** — when the Vice Presidency for Science and Technology introduces my company, the fund registers the letter and I see it in «معرفی‌نامه‌ی معاونت» (also if I register later). With a **fund limit** I go through the credit case; with **specified collateral** I upload the nine-document short case and the approver sends it with OTP. If the letter needs a **credit improver** I name it (name, ID, kind, the signed undertaking) within one Jalali month — otherwise the letter is rejected. When ready I start the request: it opens at the worksheet with the letter's service and amount.

**Raising investment (crowdfunding)**
- I introduce a project (title, summary, stage, amount). The fund asks for more documents, sends me to credit scoring (my case opens), rejects, or — the fund manager only — selects it for **crowdfunding**, which opens the crowdfunding application.
- The fund prepares the **offering terms** from my approved application after the financing contract is signed in person, and publishes them; I see the amount raised, never who invested.
- After issuance the fund **disburses** the money to one of my verified accounts; I **repay** principal and return from my wallet with OTP, any time up to maturity («تأمین مالی»), with reminders 30, 7 and 1 days before.

```mermaid
flowchart TD
  subgraph Applicant
    A1[Case opens automatically<br/>pre-filled from KYB] --> A2[Form, 4 years of figures, documents]
    A2 --> A3[Sign letter, pay or be exempt from fee, submit — OTP]
    A4[Confirm visit or ask another date]
    A5[Credit limit issued<br/>valid 12 months]
  end
  subgraph Fund staff
    S1[Review every item<br/>accept / fix / reject] --> S2[Verify and lock figures, visit]
    S2 --> S3[Analyst: calculation A and B<br/>B only if higher and checked]
    S3 --> S6[Compliance officer → fund manager with a comment]
    S6 --> S7[Fund manager, the CEO: committee meeting held, edit ceilings, accept or decline — OTP]
    S7 --> S8[Compliance officer releases to the company with explanations]
    S5[Fund manager may adjust the limit later]
  end
  A3 --> S1
  S1 -. sent back .-> A2
  S2 --> A4
  S6 -. sent back .-> S3
  S8 --> A5
  A5 -.-> S5
```

**Credit case**
- My credit case opens for a reason — a signed service letter, an investment request sent to credit scoring, or crowdfunding (doc 09 S6) — pre-filled from KYB; the articles and gazette I uploaded at KYB already count. At the start I am told that credit assessment and the credit limit do not mean the fund will grant financing or services.
- I fill in the 9 form sections and see, while typing, what is missing in each.
- I enter the **current-year trial balance** (to the end of the last completed season, shown; **not in spring**, when only the four years are needed) and **four years** of statements, in million rials, with automatic totals and a balance check. The fund calculates the limit twice: on the four years of statements, and on the trial balance plus the three latest years.
- I upload documents into a checklist with one slot per person, year, location or bank account:
  - **financial statements** and **tax returns** for each of the four years — for a year without a tax return I upload a letter and choose the reason (newly established, inactive, exempt, other);
  - **ID papers**: every page of the birth certificate and both sides of the national card, as several files;
  - **six-column trial balance of the current year up to the end of the last completed season** (the period is shown; not asked for in spring), at the general, subsidiary and detail levels (one file per level);
  - **insurance list** (no payment receipt);
  - **first pages of important contracts or sales invoices**, as many files as needed;
  - **product catalogue** (required);
  - the **Etebarito credit report** for the company and each director, with a step-by-step guide on getting it;
  - the **lease** or title deed of each location (no template; it shows the company has a real location), and the **credit-inquiry permission form** — the fund's form to download: the legal-entity page for the company, the natural-person page for each board member;
  - There is no signature-certificate document: the digital signature is taken in the system.
- I pay the assessment fee from the balance (unless the fund waives it or exempts the company), accept the commitment and submit with OTP. Until then the case page lists exactly what blocks submission.
- If the fund sends items back, I see its note on each, fix only those and resubmit; extra documents the fund asks for appear in my checklist.
- I see the fund's messages next to each document and form section and reply there (the fund's internal notes are never shown to me).
- I confirm the proposed visit date or ask for another (a ticket). The proposal tells me that two assessors and one specialist from the fund will come and that the CEO, with one technical or financial staff member, must be present.
- After the release I see my **guarantee and facility ceilings for each collateral** (cheque and promissory note, second- or first-degree mortgage).
- Until the fund decides, my case shows "awaiting the fund's decision". Then I see my credit limit (and the collateral it is based on), validity, usage, ceilings with other collateral and the compliance officer's explanation of the numbers — never the scoring coefficients — or a decline with the explanation. If the fund adjusts the limit later, I am notified. With the limit, my waiting service letters are checked and continue to the worksheet.

**Crowdfunding applications** (only after the fund selected the investment request)

```mermaid
flowchart TD
  P1[Describe the project<br/>amount, evidence it started] --> P2[Preparer → approver submits with OTP]
  P2 --> P3[Screening: pass / return / reject]
  P3 -. returned with tasks .-> P1
  P3 --> P4[Application fee if the tariff has one<br/>unless exempt]
  P4 --> P5[Limit check: project Ra and Re]
  P5 --> P6[Committee — fund manager]
  P6 --> P7[Offering terms → published → subscriptions]
  P7 --> P8[Issuance, disbursement, repayment, payouts]
```

- As a preparer, I describe the project, upload evidence that it has started, choose the **service** (guarantee or facility) and the **collateral** I offer, set a binding amount within the ceiling shown for that choice and save a draft (the form still asks for a proposed rate; the fund sets the final rates later).
- As a preparer I send it for approval; as an approver I submit it with OTP.
- If it is returned, I complete the fund's tasks and resubmit; if there is an application fee, I pay it (or the fund waives or exempts it).
- I follow its stage; I can withdraw it with a reason; an inactive application expires after 60 days.

## 4. Fund staff

**Compliance officer** — KYB queue (registry next to the declaration, risk warnings, the introduction letter; approve, reject, ask for information); bank accounts that did not match; held deposits (why each was held): credit to the company or send back, with a reason.

**Analyst** — takes a case; reviews each document in a viewer (every open is logged) and each form section; asks for extra documents; returns the case or declares documents complete; corrects figures with a reason and locks them; records credit-bureau and Sana inquiries for the company and each director (the missing ones are flagged); proposes the visit and the visitor; scores with Rc, Ra, Re and reasons while watching both calculations live (A: four years of statements; B: trial balance + three years); if B is higher, checks the trial balance against the tax returns and other documents before B can be used; sends the round with a summary; records guarantees and facilities the company already holds with the fund (each uses its share of the norm; released with a reason); screens applications and runs the limit check for the request's service and collateral, with Ra and Re pre-filled from the company's case (changeable for the project); writes to the company or leaves internal notes (optionally addressed to roles) on any document or form section; answers support tickets.

**Credit manager (مدیر اعتبارات)** — everything an analyst does, plus dividing cases between analysts (the queue shows who owns each case, and each analyst has "my cases").

**Compliance officer (credit case)** — receives the analyst's round, sends it to the fund manager with a comment or back to the analyst with the reason (never a round they prepared); after the fund manager's decision, releases it to the company with an explanation of the numbers (this issues the limit, or tells the company it was declined).

**Technical expert** — files the visit report and records originals received.

**Fund manager (the fund's CEO)** — decides on each limit after the compliance officer's referral: confirms the committee meeting was held and enters its date; sees both calculations, each period separately (the trial balance marked as not annualised), and the guarantee and facility ceilings for each collateral; may edit those numbers; accepts or declines with a comment, with OTP (never a round they prepared); **adjusts an issued limit** up or down by changing Rc/Ra/Re or the collateral class, with a live preview, a reason and OTP (the old limit is kept in history; the company is notified); **exempts a company from a fee in advance** (assessment or application fee, OTP; unpaid invoices are waived), or waives single invoices; publishes fee tariff versions (a fee can also be set to zero for everyone); uploads templates for checklist items (currently the credit-inquiry form only); approves large withdrawals (10 billion rials and above); edits the rate policy (rates, minimum spread, repayment order, VAT) and publishes new versions of the scoring method (every number of the workbook, validated), with OTP.

**Finance officer** — takes withdrawals into the finance queue or rejects them, sends them through Jibit Cobank with OTP; sees invoices and the ledger trial balance (balanced or not, balances per account).

**Service flow (doc 09)** — the analyst records Ghazal by hand and opens routes with ceilings (prefilled from the rules) or declines; screens worksheets (pass, return with items per field or document, reject), runs the project's limit check (Ra × Re on the company's — or the buyer's — limit; rejects with a reason when it does not fit), records the visit (or reuses a recent case visit) and the pre-defense; the fund manager records the committee (approved amount, collateral, commitments, conditions; the amount is deducted from the limit); the credit manager records the Innovation Fund's letter and closes the contract. The credit manager or analyst edits the **service rules**; the fund manager sets the **rates per service** with OTP. Experts confirm, cancel and close **consultations**; the fund's admins correct the **holidays**. The analyst or credit manager registers **VP letters**, reviews short cases and improvers, and after a rejection records the fund manager's signature and the notice in «سامانه‌ی خدمت».

**Crowdfunding and offerings** — the tokenisation officer or the fund manager decides investment requests (crowdfunding: the fund manager only); the fund manager records the committee of the crowdfunding application; the tokenisation officer prepares the offering terms and sends them; the fund manager returns or publishes them, closes or withdraws the offering and **confirms issuance** (token deployed and units minted through the chain queue); finance prepares the **disbursement** and the **payout runs**, the fund manager approves them (never the preparer), finance sends; the fund manager may **declare default**, after which recoveries are paid in runs.

**Staff administration (doc 09 S29)** — the super admin and the fund manager add staff with several roles, suspend and reactivate them, edit the **permission matrix** (and create custom roles from a role's capabilities), record **substitutes** with the delegation letter (the substitute works with the absent person's roles; actions are audited on their behalf), route each workflow step's task to a role with a deadline (overdue tasks reach the fund manager), and set the **separation-of-duty rules** (one part of a request's review per person; a second approver for rules and rates). The staff menu and buttons follow the matrix.

**Super admin and auditor** — the operations page: the operations page: blockchain transactions (process now, retry failed), background jobs (run now), the audit log and its integrity check.

```mermaid
flowchart TD
  W1[Company preparer requests a withdrawal] --> W2[Company approver confirms — OTP]
  W2 --> W3[Finance queues or rejects]
  W3 --> W4{10 billion rials or more?}
  W4 -- yes --> W5[Fund manager approves — OTP]
  W4 -- no --> W6
  W5 --> W6[Finance sends via Jibit Cobank — OTP]
  W6 --> W7[Money arrives, or returns to the balance]
```

## 5. What happens automatically

Deposits are checked and credited or held; bank transfers and disbursements are confirmed or reversed; digital-ID changes,
token deployment, minting and burning go to the chain with retries; SMS and invitation codes are delivered; KYB reminders
and expiry; inactive applications expire; credit limits expire after 12 months; inactive cases close; unanswered tickets
escalate to the fund manager after a business day; visit and consultation reminders; offerings close on their date or target;
repayment reminders and maturity; VP letters' improver deadlines (the clock starts with the limit; a missed deadline rejects
the letter and opens the notice task); staff tasks past their chain deadline reach the fund manager's list.
