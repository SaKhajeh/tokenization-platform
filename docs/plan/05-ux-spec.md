# UX Spec v1 — Tokenization Platform (Phase 1)

_Date: 2026-11-04, updated 2026-11-24 · Companion to 02-prd-v1.md (FR IDs) and 04-integrations-jibit.md · Product language: Farsi (RTL), Jalali dates, Persian digits · Figma: https://www.figma.com/design/9pHyREdF55vvZKEEUHN1wE_

_Updated 2026-12-28 (fields): every field shows its digits in Persian whatever the keyboard; numbers, phones and rates are sent in Latin digits, prose keeps the Persian ones, and codes with Latin letters (IBAN, e-mail, CT-…) stay as they are. A date is entered as ۱۴۰۵/۱۲/۱۲ in three named boxes (سال، ماه، روز): the next box takes over when one is full or «/» is typed, a whole date may be pasted, and a wrong date is said at once (`TextInput`, `faInput`, `JalaliDateInput`, `JalaliTextInput` in `packages/ui`)._
_Updated 2026-12-28 (doc 10 C25): the page of a signed contract, for staff and for the company, has «الحاقیه‌ها»: the expert picks clauses from the text, adds one, sets new instalments or a longer term; the company reads the text and signs or declines with a reason._
_Updated 2026-12-27 (doc 10 C23–C24): the contract builder has «تغییر بندهای این قرارداد» and shows the difference to the approver; `/access` has the tab «بررسی دسترسی‌ها»; the matrix shows the analysts' permissions under the credit manager._

_Updated 2026-12-27 (doc 10 C22): `/contract-types` («انواع قرارداد») lists the types by category with the default of each service; a type's page has its rules, text, versions, the text editor and the approval with what changed._

_Updated 2026-12-27 (doc 10 C18–C20): the committee's form has «شیوه‌ی بازپرداخت» with a table of instalments; the fund's repayment card has «ثبت پرداخت به روش دیگر» and its confirmation; the payout form can settle an old debt; the company sees how each payment was made._

_Updated 2026-12-27 (doc 10 C17): the fund's repayment card proposes and decides calling the debt, new dates and forgiving the penalty; the company answers an offer of new dates on the request page and sees it on its home._

_Updated 2026-12-26 (doc 10 C15): repayments on the request pages, `/repayments` in the fund panel, cheque outcomes and the return of collateral in the registers, overdue instalments first on the company's home._

_Updated 2026-12-26 (doc 10 C14): the request page shows a facility's payments and the form for the next stage; the fund's request page has the stage review, the stages table and ending the rest._

_Updated 2026-12-22 (doc 10): company — services by family, contract steps on the request page, debt purchase, `/contracts`, `/contracts/[id]` (print), `/contracts/guarantee`, notification tabs, ticket files; fund — committee contract form, contract builder, slots, activation, debt stages, `/contracts` (registers), `/contracts/[id]` (print), `/payouts`, `/contract-settings`._

_Updated 2026-12-08 (phase 5): `/access` — staff, matrix, substitutes, chains, parameters, separation of duties; the staff menu and buttons follow the permission matrix (doc 09 S29)._

_Updated 2026-12-08 (VP): the company's «معرفی‌نامه‌ی معاونت» page and home steps; the fund's `/vp-letters` (doc 09 S28)._

_Updated 2026-12-08 (later): consultation booking on the Solar Hijri calendar (`/services/consult`) and the fund's consultations and holidays (`/consultations`), doc 09 S27._

_Updated 2026-12-08: fund panel screens for the service flow — Ghazal inquiries, service requests and the review stages, rules and rates (doc 09 §4, «Fund panel (phase 4a)»); the company's service page shows the rate._

_Updated 2026-11-25: the A-* screens of the credit path and the S-* screens for KYB, queues, credit cases and applications are built (routes: `apps/web/README.md`, `apps/admin/README.md`), from the tokens in §5; the confirmation pattern of §6 (summary → OTP sheet) is used for every step-up action._

_Updated 2026-11-24: aligned with D14 (the fund is the only issuer; companies are applicants), doc 07 (credit case and credit limit instead of an issuer profile and a credit grade; screens A-05b, A-0H variant, A-69–A-74, S-16–S-19), D16 (project companies see only the amount raised), D25–D26 (fee tariff, two rates) and D-C21 (no arrangement fee). The case screens themselves are specified in doc 07 §11 and drawn per doc 06. Farsi terms marked “to confirm” are proposals, not yet on the canvas._

---

## 1. Design principles

1. Trust before beauty. Every number shows its source and status: "تأیید شده", "در انتظار", a verifiable on-chain link. No hidden fees, and no state is ever ambiguous.
2. Money actions are never one tap. Each one goes through Review → Confirm (OTP) → Receipt. Destructive or irreversible actions get a summary sheet that spells out what will happen.
3. The next step is always obvious. Home shows one primary "next action" (finish KYB, verify the bank account, deposit, approve a subscription…). The task inbox collects everything else.
4. Org-aware, role-aware. The same app adapts to what the active organisation does (invest / get financing / both, chosen at registration — A-05b) and the member's role (admin / preparer / approver / viewer). Users never see actions they can't take; disabled states explain why.
5. Mobile-first, desktop-complete. The investor/applicant app is designed at 390 px and scales to tablet and desktop with a 2-column layout. The service app is desktop-first (1440 px) and usable on a tablet.
6. Farsi-native. Full RTL mirroring (navigation, progress, chevrons, charts). Persian digits in the UI. Amounts are shown in toman with rial available in tooltips and exports (configurable). Jalali dates everywhere.
7. Plain language. No crypto jargon in the investor UI. A token is a "واحد" (unit); the digital ID is "شناسه دیجیتال"; "blockchain record" becomes "سابقه ثبت‌شده عمومی" with a "مشاهده در بلاک‌چین" link.

---

## 2. Surfaces & information architecture

### 2.1 Public site (fund website): web, responsive

خانه | فرصت‌های سرمایه‌گذاری | تأمین مالی برای کسب‌وکارها | درباره صندوق | راهنما و پرسش‌ها | ورود / ثبت‌نام

- Home: hero ("تأمین مالی شفاف و قابل‌ردیابی برای طرح‌های فناورانه"), live stats, open and upcoming offerings, how it works (3 steps), trust strip (fund licence, guarantees, public ledger).
- Offering detail (public view): summary, terms (investor rate), "credit limit checked by the fund" (no grade), the "assessed by the fund before onboarding" label where it applies (D23), collateral summary, public documents, progress. Gated documents show a lock with "برای مشاهده، احراز هویت سازمان را تکمیل کنید".

### 2.2 App (investor + applicant), PWA

Header: org switcher (org name + avatar, ▾), notifications bell, tasks badge.

Bottom navigation (the first item sits on the right, RTL):

| Investor org | Applicant org | Both |
|---|---|---|
| خانه | خانه | خانه |
| فرصت‌ها | تأمین مالی (credit case, applications & series) | فرصت‌ها |
| سبد من (portfolio) | تعهدات (obligations) | سبد من |
| کیف پول (balance, deposit, withdraw) | کیف پول | تأمین مالی |
| بیشتر | بیشتر | بیشتر (includes کیف پول) |

بیشتر (More): کارها (tasks) · سازمان و اعضا · حساب‌های بانکی · شناسه دیجیتال · احراز هویت سازمان (KYB) · اسناد و قراردادها · اعلان‌ها · تنظیمات و امنیت (devices) · پشتیبانی · خروج.

**Since 2026-12-07 (doc 09 S10, design v2):** خانه · درخواست‌ها (services, requests, credit case, crowdfunding) · دارایی
(balance, deposit, withdraw, statement, investments) · حساب (company facts, organisation and members, KYB, bank accounts,
notifications, support, devices). Home: one next step, four tiles (تسهیلات · ضمانت‌نامه · سرمایه‌گذاری · مشاوره), up to
three requests in progress, help. Routes and screens: doc 09 §4. **Since 2026-12-08 (doc 09 S16):** the investment tile reads
«جذب سرمایه»; «فرصت‌های سرمایه‌گذاری» (list and offering page, subscribe → approve with OTP) is reached from a home card
and sits under «دارایی», whose «سرمایه‌گذاری‌ها» tab lists the company's units, units being minted, open subscriptions and
payouts received. A project company's repayments (due, repaid, remaining, pay from the wallet with OTP) sit on «پرونده و
تأمین مالی جمعی», and home shows a next step from 30 days before maturity. **Worksheets (doc 09 S21):** a request whose letter
fits opens the fund's form as a wizard (steps on the side; «قبلی» · «ذخیره» · «بعدی», which saves); the review step lists what
is missing with a link to its step; an approver sends with OTP. After sending, the page shows the review tracker, items to
fix (when returned), the committee's decision with the collateral and commitments, and «امضای تعهدات».

Desktop (≥ 1024 px): the bottom nav becomes a right-side rail; content sits in 2 columns (main + context panel).

### 2.3 Service app (staff), desktop

Right sidebar, with sections shown according to the staff member's roles:

داشبورد

صف‌ها      ← احراز هویت (KYB) · حساب‌های بانکی · واریزهای معلق · برداشت‌ها

پرونده‌های اعتباری ← cases queue (S-16) · بررسی مدارک (S-17) · ارقام مالی (S-18) · محاسبه حد اعتباری (S-19)

طرح‌ها و درخواست‌ها  ← pipeline (kanban) · بررسی حد (limit check, S-11) · بررسی دقیق (DD) · کمیته [DD and committee: D-C22]

سری‌ها     ← در حال پذیره‌نویسی · فعال · سررسید · نکول

خزانه      ← پرداخت به متقاضی (disbursement) · اجرای پرداخت سود · انتقال‌ها · موجودی و مغایرت‌گیری

توکن‌سازی و بلاک‌چین ← صف توکن‌سازی · تراکنش‌ها · مغایرت دفتر/زنجیره · کیف کارمزد

سازمان‌ها و کاربران

گزارش‌ها

پیکربندی   ← قواعد غربال · کارت امتیاز اعتباری · ماتریس تضمین · کارمزدها · قالب پیامک

گزارش ممیزی (audit)

Top bar: global search (org, شناسه ملی, series code, Sheba, tx hash), "My tasks", environment badge (STAGING in amber).

---

## 3. Key flows (screens per step)

### F1 — Sign up & organisation onboarding

A-01 Welcome → A-02 Phone/email → A-03 OTP → A-04 Personal identity (national code → Shahkar) → A-05 Create or join org (شناسه ملی) → A-06 Onboarding checklist

The checklist (A-06) is the backbone. It shows 4 steps with statuses:

1. اطلاعات سازمان (auto-filled from the Jibit legal identity, user confirms) → A-07
2. اعضا و صاحبان امضا (signatories pulled from Jibit; user marks "this is me"; invite others) → A-08
3. حساب بانکی (Sheba → instant match result) → A-09
4. ارسال برای بررسی → submitted state, ETA "معمولاً تا ۲ روز کاری"

After approval: a celebration screen, "شناسه دیجیتال سازمان شما ساخته شد", with the address shown short (copy and explorer link) and a "واریز وجه" CTA.

### F2 — Deposit (payment ID)

#### A-20 Wallet → A-21 Deposit instructions

- Shows the collection Sheba, the bank and the شناسه پرداخت in large type with copy buttons, plus a warning: "فقط از حساب‌های تأییدشده سازمان واریز کنید؛ واریز از سایر حساب‌ها برگشت داده می‌شود".
- Lists the verified source accounts.
- Deposit timeline: "دریافت شد → در حال بررسی → به موجودی اضافه شد", or "برگشت داده شد" with the reason.

### F3 — Discover & subscribe

A-10 Offerings → A-11 Offering detail → A-12 Choose units → A-13 Review & consents → A-14 Send for approval / Confirm (OTP) → A-15 Receipt

- A-11 sections: key figures (investor rate, duration, maturity in Jalali, face value, minimum), progress bar + countdown, issuer card (the fund) and project card (project company), collateral and "credit limit checked by the fund", the pre-assessment label where it applies (D23), payout example ("برای ۱۰ واحد در سررسید دریافت می‌کنید: …"), documents (lock icons where gated), under-subscription rule explained in one line.
- A-12: units stepper + amount + "موجودی کافی/ناکافی" + projected payout. If the balance is short: "واریز کنید" shortcut.
- A-13: three consent checkboxes, each with a "مشاهده" link (terms, risk disclosure incl. the repayment order D27, sharing with the fund D16). The submit button is disabled until all are ticked.
- Preparer/approver: a preparer sees "ارسال برای تأیید" → the approver gets a task + push; in single-user mode → direct OTP confirm.

### F4 — Portfolio & payout

#### A-30 Portfolio → A-31 Holding detail

- A-30: total invested, expected return, next maturity; cards per series with a status chip (پذیره‌نویسی / فعال / سررسید شده / پرداخت شده / نکول).
- A-31: units, principal, frozen payout schedule (Jalali date, amount), maturity countdown, risk status, reports and material events, "مشاهده در بلاک‌چین", signed terms PDF.

### F5 — Withdraw

A-22 Withdraw amount → A-23 Choose verified account → A-24 Review → OTP → A-25 Status tracker The tracker steps are ثبت شد → تأیید سازمان → بررسی مالی → ارسال به بانک (پایا/ساتنا/داخلی, estimated time) → واریز شد, plus a receipt link.

### F6 — Applicant: credit case, then financing

> **Superseded in part by doc 09 (2026-12-07):** the path now starts from a service — registration facts → the Ghazal
> inquiry (facilities) or straight to the letter (guarantee) → the signed request letter opens the case → limit → worksheet.
> The case's own request letter is gone (S12). The 5-step wizard below (A-42) is the crowdfunding application, open only
> after the fund selects the company's investment request (S8, S13).

Registration with the financing purpose (A-05b) → KYB → A-0H (applicant variant: next action and the 6-step path) → A-69 Case intro → A-70 Case home → A-71a / A-71 form sections, A-72 financials, A-73 documents, request letter, assessment fee → submit → fixes for returned items → A-74 Credit limit result (doc 07 §2a, §11) → "درخواست تأمین مالی" → A-40 Funding home → A-42 New application wizard (5 steps: طرح · مبلغ و مدت · منبع بازپرداخت · تضامین پیشنهادی · مدارک) → A-43 Review & submit → A-44 Application tracker

- A-41 Issuer profile is **removed** (FR-ISS-1 replaced by the credit case).
- A-42 "مبلغ و مدت": the binding amount (within the remaining limit, shown) and the duration; rates are not proposed by the applicant (set from the fund's rate policy at the terms stage, D26).
- Fees: the assessment fee before case submission and the application fee after screening, each with an invoice and payment from the balance (D25, D-C13); no arrangement fee.

- A-44: a stage tracker (ارسال → غربال → پرداخت کارمزد → بررسی حد اعتباری → [بررسی دقیق → کمیته: D-C22] → شرایط نهایی → امضای قرارداد تأمین مالی → توکن‌سازی → پذیره‌نویسی), current stage highlighted, open questions/tasks from the fund, decision + conditions, and "امضای دیجیتال قرارداد" (Jibit signing link for the financing contract, D21).
- A-45 Series dashboard (applicant): **amount raised / target only — no investor list (D16)**, the applicant rate and amount due, obligations calendar, the repayment payment ID, report-submission tasks.

### F7 — Tasks & approvals (everyone)

A-50 Tasks inbox (tabs: برای من · برای نقش من · انجام‌شده) → A-51 Task detail (linked object, comments, attachments, action buttons)

### F8 — Staff: application review → committee → listing

S-16 Cases queue → S-17 Document review → S-18 Verified financial figures → S-19 Credit limit calculation → fund manager approval (doc 07) ; S-10 Pipeline (kanban by stage) → S-11 Application workspace (tabs: خلاصه · غربال · بررسی حد اعتباری (Ra, Re, project ceiling) · DD · تضامین · شرایط (both rates, spread) · تاریخچه) → S-12 Committee session (agenda + vote panel) → S-13 Terms & schedule preview → S-14 Tokenisation queue (two-party approval) → S-15 Series control (open/close/issue/disburse/payout)

### F9 — Staff: treasury & reconciliation

S-20 Deposits needing review (to-be-decided) → S-21 Withdrawals queue → S-22 Payout run (preview lines → approve) → S-23 Reconciliation dashboard (bank ↔ ledger ↔ chain, Jibit limits & fee balance)

---

## 4. Screen inventory

(✅ = drawn in Figma v1)

#### App (A-), mobile 390 × 844 base

| ID | Screen | Roles | PRD |
|---|---|---|---|
| A-01 | Welcome / value prop | public | — |
| A-02 | Enter phone or email | public | FR-AUTH-1 |
| A-03 ✅ | OTP verify | public | FR-AUTH-1 |
| A-04 | Personal identity (national code, Shahkar) | user | FR-AUTH-6 |
| A-05 | Create / join organisation | user | FR-ORG-1 |
| A-06 ✅ | Onboarding checklist | org_admin | FR-KYB-* |
| A-07 | Organisation details (auto-filled) | org_admin | FR-KYB-1,3 |
| A-08 | Signatories & members | org_admin | FR-KYB-2, FR-ORG-6 |
| A-09 | Bank accounts + add Sheba | org_admin | FR-BANK |
| A-05b | Registration purpose (invest / financing) | org_admin | FR-ORG-2 |
| A-0H ✅ | Home (dashboard; applicant variant with the next action and the 6-step path) | all | — |
| A-10 ✅ | Offerings list (filters: باز · به‌زودی · تکمیل‌شده) | all | FR-OFF-1 |
| A-11 ✅ | Offering detail | all | FR-OFF-1,2 |
| A-12 | Choose units | preparer+ | FR-SUB-1 |
| A-13 ✅ | Review & consents | preparer+ | FR-SUB-2 |
| A-14 ✅ | Confirm (OTP sheet) | approver | FR-SUB-3 |
| A-15 | Receipt | all | — |
| A-20 | Wallet (balances + history) | all | FR-LED |
| A-21 ✅ | Deposit instructions (payment ID) | all | FR-DEP-1 |
| A-22..25 | Withdraw flow + tracker | preparer/approver | FR-WDR |
| A-26 | Transaction detail / statement | all | FR-LED-3 |
| A-30 | Portfolio | all | — |
| A-31 ✅ | Holding detail + schedule | all | FR-SER-3 |
| A-32 | Digital ID | all | FR-WAL-3 |
| A-40 | Funding home (applicant) | applicant | FR-APP |
| ~~A-41~~ | ~~Issuer profile~~ — removed; replaced by the credit case (A-69–A-74) | — | FR-ISS-1 |
| A-42 | Application wizard (5 steps) | applicant preparer | FR-APP-1 |
| A-43 | Review & submit | applicant approver | FR-APP-2 |
| A-44 ✅ | Application tracker | applicant | FR-APP-4 |
| A-45 | Series dashboard (amount raised only, D16) | applicant | FR-CLS-5 |
| A-46 | Obligations & repayment (applicant rate) | applicant | FR-PAY-1,2 |
| A-47 | Submit report / material event | applicant | FR-MON |
| A-69 … A-74 ✅ | Credit case: intro, home, form, financials, documents, credit limit result | applicant | FR-ISS-1 (doc 07 §11) |
| A-50 ✅ | Tasks inbox | all | FR-TASK |
| A-51 | Task detail | all | FR-TASK |
| A-60 | Members & roles + invite | org_admin | FR-ORG-3 |
| A-61 | Documents & contracts | all | FR-DOC |
| A-62 | Notifications | all | FR-NOT |
| A-63 | Security & devices | all | FR-AUTH-3 |
| A-64 | Org settings (single-user mode) | org_admin | FR-ORG-5 |

#### Service app (S-), desktop 1440 × 900 base

| ID | Screen | Roles |
|---|---|---|
| S-01 | Dashboard (queues, KPIs, alerts) | all staff |
| S-02 ✅ | KYB queue + case review (Jibit checks side-by-side) | compliance |
| S-03 | Bank account exceptions | compliance |
| S-16 … S-19 ✅ | Credit cases: queue, document review, verified figures, credit limit calculation | analyst, technical expert, fund manager |
| S-10 ✅ | Applications pipeline (kanban) | analyst, fund manager |
| S-11 ✅ | Application workspace — limit check (redrawn 2026-11-15) | analyst, expert (scoped) |
| S-12 | Committee session & voting | committee, fund manager |
| S-13 | Terms & schedule editor/preview | analyst, fund manager |
| S-14 | Tokenisation queue (two-party approval) | tokenisation, fund manager |
| S-15 | Series control centre | fund manager, finance |
| S-20 | Deposits review (to-be-decided) | finance, compliance |
| S-21 | Withdrawals & disbursements (to project companies) queue | finance, fund manager |
| S-22 | Payout run | finance, fund manager |
| S-23 | Reconciliation & treasury (Jibit balance, limits, fee balance, gas) | finance, tokenisation |
| S-24 | Chain transactions | tokenisation |
| S-30 | Organisations & users | compliance, super admin |
| S-40 | Reports | all (by role) |
| S-50 | Config (rules, scoring method, fee tariff, rate policy, templates) | fund manager, super admin |
| S-60 | Audit log | auditor, super admin |

#### Public site (W-)

W-01 Home · W-02 Offerings · W-03 Offering detail · W-04 Apply for financing (for applicants; public fee tariff) · W-05 How it works / FAQ · W-06 About the fund · W-07 Legal pages.

---

## 5. Visual design foundations

(Implemented in Figma as the Tokens variable collection + text styles.)

### 5.1 Colour (deep blue + grey, consistent with the fund prototype)

| Token | Hex | Use |
|---|---|---|
| primary-900 | #0A2A66 | headers, balance cards, sidebar |
| primary-700 | #0F3F99 | primary buttons, active nav |
| primary-500 | #2563EB | links, focus ring |
| primary-100 | #E6EEFC | selected backgrounds, highlight cards |
| neutral-900 | #0F172A | body text |
| neutral-600 | #475569 | secondary text |
| neutral-400 | #94A3B8 | placeholders, inactive icons |
| neutral-300 | #CBD5E1 | borders |
| neutral-100 | #F1F5F9 | app background |
| surface | #FFFFFF | cards |
| success-600 / -100 | #16A34A / #DCFCE7 | verified, paid, active |
| warning-600 / -100 | #B45309 / #FEF3C7 | pending, watch, expiring |
| danger-600 / -100 | #DC2626 / #FEE2E2 | rejected, default, failed |
| info-600 / -100 | #0369A1 / #E0F2FE | subscription open, informational |

Contrast: all text pairs meet WCAG AA (body text ≥ 4.5:1).

### 5.2 Typography

- Font: Vazirmatn (open source, OFL), with Persian (fa) digits.
- Text styles: Display 28/Bold · H1 22/Bold · H2 18/Bold · H3 16/SemiBold · Body 14/Regular (line height 170%) · Body Medium 14/Medium · Small 12/Regular · Small Medium 12/Medium · Number L 24/Bold · Button 14/SemiBold.
- Amounts: thousands separator ٬, unit "تومان" after the number.

### 5.3 Layout & shape

- 4-pt spacing grid (4, 8, 12, 16, 24, 32). Mobile margins 16. Card padding 16.
- Radius: 12 for cards, 10 for buttons and inputs, 999 for chips, 20 for the top corners of bottom sheets.
- Elevation: cards use a 1 px neutral-300 border; bottom sheets sit over a 45% scrim.
- Touch targets ≥ 44 px.

### 5.4 Core components

Built in Figma: Button (Primary / Secondary / Outline / Danger, Label property) · Status Chip (Neutral / Info / Success / Warning / Danger, Label property) · Bottom Nav (Active = Home / Offerings / Portfolio / Wallet / More) · App Header (Org name property) · Offering Card (Title, Issuer properties) · Service Sidebar · 22 icons (Icon/*). Still to build as components: Input (text, amount, Sheba, OTP, Jalali date) · Stepper (horizontal + vertical) · Bottom sheet · List row · Tabs · Empty state · Banner · Toast · Copy field · Document row · Data table · Kanban card · Vote panel · Diff/compare panel.

### 5.5 Status vocabulary (Farsi labels, used everywhere)

| Key | Label | Colour |
|---|---|---|
| draft | پیش‌نویس | neutral |
| pending_approval | در انتظار تأیید | warning |
| in_review | در حال بررسی | info |
| approved / verified | تأیید شده | success |
| rejected | رد شده | danger |
| subscription_open | در حال پذیره‌نویسی | info |
| active | فعال | success |
| matured | سررسید شده | warning |
| paid_out | پرداخت شده | success |
| cancelled | لغو شده | neutral |
| defaulted | نکول | danger |

### 5.6 Microcopy glossary

| Concept | Farsi |
|---|---|
| Token / unit | واحد |
| Series | سری (اوراق) / فرصت سرمایه‌گذاری |
| Subscription | پذیره‌نویسی |
| Issuer (the fund) | ناشر (صندوق) |
| Applicant / project company | متقاضی تأمین مالی |
| Fund (sponsor) | صندوق (نهاد ارزیاب و ارائه‌دهنده) |
| Digital ID | شناسه دیجیتال |
| Payment ID | شناسه پرداخت |
| Maturity | سررسید |
| Guarantee | تضمین / ضمانت‌نامه |
| Credit case | پرونده اعتباری |
| Credit limit | حد اعتباری |
| Applicant rate / investor rate | نرخ متقاضی / نرخ سرمایه‌گذار (to confirm) |
| Assessment fee | کارمزد ارزیابی (to confirm) |
| Under-subscription rule | قاعده عدم تکمیل پذیره‌نویسی: «همه یا هیچ» / «تأمین به میزان جذب‌شده» |
| Approve / prepare | تأیید / تهیه و ارسال برای تأیید |

## 6. Interaction rules

- Confirmation pattern: primary CTA → bottom sheet with a summary (what, amount, from/to, fees, what happens next) → OTP (6 boxes, auto-submit, resend timer 2:00) → result screen with a receipt.
- Disabled actions explain themselves: e.g. "برای پذیره‌نویسی ابتدا احراز هویت سازمان را تکمیل کنید" + link.
- Long processes show a tracker, never a spinner: KYB, deposit, withdrawal, application, series.
- Empty states carry a single CTA.
- Errors: inline for fields; a banner for server errors, with a support code (the request ID).
- Numbers: always formatted; amounts above 1 billion toman can be abbreviated ("۱٫۲ میلیارد تومان") with the full value in a tooltip/expand.
- Accessibility: labels on every input, focus states, screen-reader names for icons, no meaning carried by colour alone (chips have text).

---

## 7. Figma

- File: Tokenization Platform — UX v1 → https://www.figma.com/design/9pHyREdF55vvZKEEUHN1wE
- Pages:
  - 01 Foundations: colour variables, text styles, icons, Button / Status Chip / Bottom Nav / App Header components.
  - 02 App — Mobile (390 px): A-03 OTP · A-06 Onboarding checklist · A-0H Home · A-10 Offerings · A-11 Offering detail · A-13 Review & consents · A-14 OTP confirm sheet · A-21 Deposit (payment ID) · A-31 Holding detail · A-44 Issuer application tracker · A-50 Tasks. The Offering Card component sits to the left of the screens.
  - 03 Service app — Desktop (1440 px): S-10 Applications pipeline · S-02 KYB case review. The Service Sidebar component sits to the left of the screens.
- Next round: A-02/A-04/A-05/A-07–A-09 (onboarding details), A-12 units picker, A-22–25 withdraw, A-42 application wizard, A-45 issuer series dashboard, S-11 application workspace, S-12 committee, S-14 tokenisation queue, S-22 payout run, S-23 reconciliation, plus the public-site home.
