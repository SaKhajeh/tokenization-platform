# 11 — The guide: tours, lessons and practice

_Date: 2026-12-29 · Owner: Salman Khajeh · Status: as built_

The app teaches itself. Every role has its own tour on the real pages; the fund's people also have short lessons and a
practice mode. The aim is that an administrator can run the platform without a training session.

## 1. What there is

| Part | Company app | Staff app |
|---|---|---|
| **Tour** | One for each role: مدیر سازمان، تهیه‌کننده، تأییدکننده، مشاهده‌گر | One for each of the ten roles; a custom role gets the pages its permissions open; several roles give one tour without repeats |
| **When** | Offered on the first visit to the home page; «بعداً» or closing it means it is not offered again. Again from «حساب ← راهنما» | The same on the dashboard; again from «راهنما و آموزش» in the menu. A new role is offered its own part |
| **Lessons** | — | 15 lessons in three groups (for all, daily work, administration), each with «نشانم بده» on the real page and a few questions. Learned = every question answered right |
| **Practice** | — | (1) one request from review to payment, sitting in each role's chair in turn; (2) users and permissions over sample staff, eight tasks |
| **Progress** | — | Administrators see who has seen the tour and which lessons are left |

## 2. Decisions

| # | Decision |
|---|---|
| G1 | A tour step points at a real element (`data-tour`, a tab, a card or a menu item). If it is missing the card stands in the middle; the browser test fails, so a changed page cannot leave a step pointing at nothing. |
| G2 | Steps and lessons follow **permissions**, not role names alone: a page the person cannot open is left out. |
| G3 | Progress is kept on the server (`guide_progress`), so a second device does not ask again. Only known keys are accepted (`@tp/domain/guide`). «done» never goes back to «skipped». |
| G4 | **The practice never reaches the server.** While it is on, the client's only way out (`Api.net`) is answered inside the browser, uploads included, and the person's session is neither used nor changed. A yellow strip says so on every page. It lives in the tab's session storage and ends with the tab. |
| G5 | The request practice shows the real pages over the API's own recorded answers (`apps/admin/public/practice/request.json`), with sample names and dates moved to today. What the person types is not kept: the sample goes on with its own numbers. |
| G6 | The access practice starts from the platform's real roles, default permissions and chains with sample staff, and really changes with what the person does, the access check included. |

## 3. Where things are

- Catalogue (which lessons and practices exist, for which permissions): `packages/domain/src/guide.ts`.
- Texts: `apps/admin/guide/tours.ts`, `lessons.ts`, `practice-access.ts`, `practice-request.ts`; `apps/web/guide/tours.ts`.
- The tour's card and light: `packages/ui/src/tour.tsx`; state and the first offer: `packages/client/src/guide.tsx`.
- Practice: `apps/admin/guide/practice.ts` (answers), `components/PracticeCoach.tsx` (strip, coach, ring).
- API: `GET me/guide`, `PUT me/guide/:key {state: done|skipped}`, `GET admin/guide/progress` (permission `admin.users`). Migration `041_guide.sql`.

## 4. Keeping it right

- **A page, tab or button changed:** correct the step's text and target. `e2e/t27-guide.mjs` runs every role's tour, every «نشانم بده», every lesson's questions and both practices.
- **The path of a request changed** (a stage, a button, an answer of the API): record the practice again with
  `SCRIPTS="t1 t2 t3 t4 record-practice" ./e2e/run-all.sh`, then compare the states it prints with `practice-request.ts`. `guide-content.test.ts` fails when they no longer match.
- **A rule changed** that a lesson teaches: change the lesson in the same commit, like the plan documents.
