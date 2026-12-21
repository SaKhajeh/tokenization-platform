# Demo: services and contracts (doc 09 redesign, 1405/09/30; revised the same day)

`demo.html` is a single page that plays the redesigned service and contract workflows before they are coded. It shows:

- the company app at phone width, in the apps/web look;
- the staff panel at desktop width, in the apps/admin look.

Both share one state. Nothing is saved or sent.

## What it covers

- **Company app.** The empty home for a company with no services yet (the v2 home). A notification centre: every event and message from staff lands there, not on the home screen, and the bell shows the unread count. When the company finishes an action, its notice is ticked «انجام شد»; the «نیاز به اقدام» tab groups notices into waiting and done. Service pages list the Innovation and Prosperity Fund credit line first. The company can't register a VP letter: staff register it, and the company sees it on the home screen and under its requests. Also: requests and contracts, and the debt-purchase cheque form. Signing is digital first; then the company picks one of the time slots the expert proposed for signing in person. Support is under «حساب»: tickets, with files in both directions (no live chat for now). A company without a credit limit can't request financing or a guarantee: the home screen and service pages send it to its credit case («پرونده‌ی اعتباری»), and the services open once the limit is set. No «برای همه» labels: only the knowledge-based condition of the credit line is shown.
- **Staff panel.** Each role has its own queue: credit expert, committee secretary, fund manager, credit manager and finance officer. Supported steps:
  - scoring;
  - committee decision, with contract numbers locked and collateral per contract (gold included);
  - the rule "framework ceiling ≤ credit limit; every drawdown reduces both";
  - the debt-purchase rate and cheque review;
  - the contract builder: the expert fills the fields, saves numbered versions to the file, prints or downloads Word;
  - maker–checker approval;
  - time slots for in-person signing (the expert proposes two to four; the company picks one), then in-person signing and collateral handover;
  - activation of a «قرارداد دفعات» (the framework: financial services or guarantees, many times) by management (the fund manager) after in-person signing;
  - payment in three steps: the finance officer issues a payment order, the finance manager approves it (a different person), and the finance officer records the transfer with the bank tracking number; the company gets a receipt;
  - guarantee issue;
  - registering VP letters (letter number and date, amount, jo'ale or qard, with or without guarantor, funding mode, letter image);
  - the support desk: tickets, replies with files;
  - the credit case: the credit expert reviews it and proposes a limit, the fund manager decides, the limit is announced. A VP letter funded through the fund's limit waits at «تعیین حد اعتباری» until then; one with specified collateral doesn't need a limit.
- **Registers.** «قراردادهای دفعات», the cheque and collateral register, contract templates and fund settings.
- **Workflows.** Every one except a VP letter with specified collateral starts after the company's credit limit is set.
  - Debt purchase (all companies).
  - Internal facilities, with a «قرارداد دفعات» (financial services) for trusted companies.
  - Innovation Fund credit line (knowledge-based companies only: jo'ale; qard for prototyping).
  - VP letter facilities, starting from a letter that staff register.
  - Guarantees: single, or multiple under a ceiling. The first guarantee under a ceiling goes through the full contract path; later ones are check → deposit → issue.

## How it is built

`build.sh` assembles the page from:

- the apps' real stylesheets: `packages/ui`, `apps/web` and `apps/admin`, plus small additions in `company.css`, `staff.css` and `contract.css`;
- the real Jalali and money helpers from `packages/domain` (bundled with esbuild);
- `templates.js`, the anonymized contract templates as text.

`fieldize.py` and `fieldize_parties.py` turn the dashed and dotted blanks in the templates into «fields» for this bundle. The same change still has to be made in the .docx templates before coding.

Run `docs/demo-services/build.sh` after changing `app.js`, the CSS or the templates.
