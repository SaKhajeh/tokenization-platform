# Plan documents

These are the **living plan documents** of the project. They are kept in the repository and updated in the same
change as the code, so the plan always says what has been decided and what has been built.

| Doc | Content | Last updated |
|---|---|---|
| `01-master-plan.md` | Decisions (D1–D27), roadmap, legal track, open questions, **deliverables log** (what was built, with test counts) | 2027-01-02 (v0.64) |
| `02-prd-v1.md` | Phase 1 requirements (FR IDs; **(built)** marks what exists), state machines, business rules, permissions | 2026-12-08 (v1.1, §7.5a–d) |
| `03-data-model-and-api.md` | Tables, ledger posting map, jobs, REST API, contract interfaces | 2026-12-27 |
| `04-integrations-jibit.md` | Jibit endpoints per flow, data model additions, jobs, open questions | 2026-11-04 (v0.2) |
| `05-ux-spec.md` | IA, flows, screen inventory, design tokens, glossary | 2026-12-27 |
| `06-figma-status.md` | Where every screen is designed (Figma + Claude canvas) | 2026-11-24 |
| `07-case-file-and-credit-scoring.md` | Credit case and the fund's credit-limit method (D-C1–D-C41, workbook findings W1–W14) | 2026-11-27 |
| `08-user-stories.md` | What each kind of user can do today, with flowcharts (investing, services, crowdfunding, fund staff) | 2026-12-08 (v7) |
| `09-service-flow.md` | The service flow as approved and built: decisions S1–S30, data, API, phases 1–6, screens | 2026-12-08 (v1.0) |
| `10-services-and-contracts.md` | Six service families and real contracts after the committee: builder, approval, signing, multiple-use contracts, payment, debt purchase, guarantees, addenda (decisions C1–C25) | 2026-12-28 (C25) |
| `11-guide.md` | The guide: role tours, lessons, practice mode, and how to keep them right | 2026-12-29 |

**Precedence:** where an older document disagrees with a newer one, the newer one wins. On 2026-11-24 the PRD (v1.1),
the data model (03) and the UX spec (05) were aligned with D14 (the fund is the only issuer; companies are applicants),
doc 07 (credit case and credit limit instead of issuer onboarding, the A–D grade and the grade-based guarantee matrix),
D16, D20, D23 and D25–D27. Since 2026-12-07 doc 09 (service flow) governs everything from choosing a service to the contract, and the crowdfunding
path from the investment request to payouts; where it differs from 02/05, doc 09 wins. Doc 10 extends doc 09 after the committee and adds the new families; where they differ, doc 10 wins. Doc 04 (Jibit) predates D14 and still says "issuer" for the project company in
places; read it as "project company / applicant".

**How to update:** see `01-master-plan.md` §7. In short: decisions and the deliverables log go in 01; requirements in
02; tables, jobs, endpoints and config in 03; Jibit in 04; screens in 05/06; the credit case and scoring in 07. Each
changed document gets a dated `_Updated …_` line under its title.

The documents 02–07 were imported on 2026-11-24 from a text export of the claude.ai project "Tokenization Platform";
tables, code blocks and headings were rebuilt as Markdown.
