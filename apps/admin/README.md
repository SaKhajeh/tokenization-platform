# apps/admin — service app for fund and platform staff

Next.js 16, Farsi RTL, desktop-first (1440 px) with a right sidebar filtered by the staff member's roles (UX spec §2.3).
Same design system and client as `apps/web`; sessions are separate. `/api/v1/*` is proxied to the API (`API_URL`).

| Route | Screen | Roles |
|---|---|---|
| `/` | Dashboard: task queue for my roles, internal notes for me (S-01) | all staff |
| `/kyb`, `/kyb/[id]` | KYB queue and review: registry next to the declared details, risk flags, the introduction letter, decision (S-02) | compliance |
| `/bank` | Bank accounts that did not match automatically (S-03) | compliance |
| `/withdrawals` | Queue → fund manager approval above the threshold (OTP) → send (OTP) (S-21) | finance, fund manager |
| `/cases`, `/cases/[id]` | Credit cases by stage, with the owning analyst and "my cases"; the credit manager assigns cases; the fund manager grants fee exemptions and adjusts issued limits (live preview, OTP); workspace: overview and access log (with existing guarantees once the limit is issued), documents with a viewer and a conversation per document (to the company or internal notes to roles), inquiries per company and director, (accept / needs fix / reject, originals), form review, verified figures (each change with a reason) and lock, site visit, both calculations live (A: four years of statements; B: trial balance + three years) with a per-period table for the committee, the compliance officer sends the analyst's round to the fund manager (or back), the fund manager (the CEO) confirms the committee meeting and accepts or declines with editable ceilings (OTP), and the compliance officer releases it to the company (S-16 … S-19) | analyst, credit manager, technical expert, compliance officer, fund manager |
| `/applications`, `/applications/[id]` | Crowdfunding applications by stage; screening (checklist, items returned to the applicant), the limit check with a live project ceiling (S-10, S-11), the committee decision (doc 09 S14) and the offering terms form (S15) | analyst, fund manager, tokenisation officer |
| `/inquiries`, `/inquiries/[id]` | Ghazal inquiries: record Ghazal by hand, open routes with ceilings or decline (doc 09 S2) | analyst, credit manager |
| `/service-requests`, `/service-requests/[id]` | Service requests and the worksheet review: screening, limit check, visit, pre-defense, committee, Innovation Fund, contract (doc 09 S21–S26) | by stage |
| `/vp-letters`, `/vp-letters/[id]` | VP letters: register, short case, improver, rejection notice (doc 09 S28) | analyst, credit manager |
| `/access` | Staff administration: staff, roles, permission matrix, substitutes, chains, parameters, separation of duties (doc 09 S29) | super admin, fund manager |
| `/consultations` | Consultations (confirm, cancel, held or missed) and holidays (doc 09 S27) | experts; holidays: super admin, fund manager, credit manager |
| `/service-rules` | Service rules and rates, with history (doc 09 S4, S25) | analyst, credit manager; rates: fund manager |
| `/investments` | Investment requests: more documents, credit scoring, crowdfunding (fund manager only) or reject (doc 09 S13) | tokenisation officer, fund manager |
| `/series`, `/series/[id]` | Offerings: terms to publish, open windows, closed; terms, subscriptions with company names, history; edit and send; return, publish, close, withdraw (doc 09 S15–S16) | tokenisation officer, fund manager |
| `/deposits` | Held deposits: why each was held; credit to the company or send back, with a reason | compliance |
| `/tickets`, `/tickets/[id]` | Support tickets: queue with due times and overdue flags, conversation, take, close | all staff |
| `/invoices` | Fee invoices; waive with a reason (OTP) | fund manager, finance |
| `/config` | Fee tariff, rate policy and scoring method — each a new version with OTP (fund manager); templates for checklist items |
| `/ops` | Ledger trial balance; blockchain transactions (process, retry); background jobs (run now); audit log and integrity check | finance, tokenisation, super admin, auditor | fund manager and others (read) |

Not built yet: committee, terms and tokenisation queue, series control, payout runs, reconciliation, reports.

```bash
npm run dev -w @tp/admin    # :3002
```

Staff roles are granted with `npm run seed:staff -w @tp/api -- <mobile> <role…>` (after the user has logged in once),
or in local development with `DEV_STAFF` when the API starts (see the root README).
