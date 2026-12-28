// doc 10 C23–C24: the expert changes a clause of one company's contract, the credit manager reads the difference and
// approves; then the access page: what would stop work, a custom role made from the auditor that reads and cannot act.
// Goes on with the request t21 left at the committee.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, CM, FO, api, buildContracts, committee, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
const an = await staffPage(b, AN), fm = await staffPage(b, FM), cm = await staffPage(b, CM);
// one request of a service at a time: t21 left this one before the committee
const id = (await api(p, "GET", "/service-requests")).find((x) => x.service === "internal" && x.status === "committee").id;
const url = `${ADMIN}/service-requests/${id}`;
await committee(fm, url, "40000000", "230-text");

await an.goto(url);
await an.getByRole("button", { name: "تغییر بندهای این قرارداد" }).first().click();
const find = an.getByLabel("جست‌وجو در متن");
await find.fill("مبلغ جعل (عدد)");
await an.locator(".para").getByRole("button", { name: "ویرایش" }).first().click();
await an.getByText(/این مقدارها باید در بند بماند/).waitFor();
const box = an.getByLabel("متن بند");
await box.fill((await box.inputValue()).replace("«مبلغ جعل (عدد)»", "۵۰۰"));
await an.getByRole("button", { name: "ذخیره‌ی بند" }).click();
await an.getByText(/از مصوبه یا سامانه می‌آید و باید در بند بماند/).waitFor();
await shot(an, "230-text-1-locked");
await an.getByRole("button", { name: "انصراف" }).click();
await find.fill("تأخیر در اجرای برنامه عملیاتی");
await an.getByRole("button", { name: "افزودن بند پس از این" }).first().click();
await an.getByLabel("بند تازه").fill("تبصره‌ی ویژه: شرکت هر سه ماه گزارش پیشرفت را به صندوق می‌دهد.");
await an.getByRole("button", { name: "ذخیره‌ی بند" }).click();
await an.locator(".changes .now", { hasText: "هر سه ماه گزارش پیشرفت" }).waitFor();
await shot(an, "230-text-2-changed");
await buildContracts(an, url, "230-text");
await cm.goto(url);
await cm.locator(".changes .now", { hasText: "هر سه ماه گزارش پیشرفت" }).waitFor();
await shot(cm, "230-text-3-approver");
await cm.getByRole("button", { name: "تأیید و ارسال برای امضا" }).click();
await cm.getByText("منتظر تأیید شرکت با رمز پیامکی").waitFor();
const cid = (await api(p, "GET", `/contracts?request_id=${id}`))[0].id;
if (!JSON.stringify(await api(p, "GET", `/contracts/${cid}/preview`)).includes("هر سه ماه گزارش پیشرفت")) throw new Error("the company does not see its clause");

// access
await fm.goto(`${ADMIN}/access`);
await fm.getByRole("tab", { name: /بررسی دسترسی‌ها/ }).click();
await fm.getByText("آنچه کار را متوقف می‌کند").waitFor();
await shot(fm, "231-access-1-check");
await fm.getByRole("tab", { name: "نقش‌ها و مجوزها" }).click();
await fm.getByLabel("نام نقش تازه").fill("ناظر بیرونی");
await fm.getByLabel("مجوزها از").selectOption("auditor");
await fm.getByRole("button", { name: "ساخت نقش" }).click();
await fm.getByRole("columnheader", { name: "ناظر بیرونی" }).waitFor();
if (!(await fm.getByLabel("دیدن احراز هویت و حساب‌های بانکی — ناظر بیرونی").isChecked())) throw new Error("the role cannot read");
for (const c of ["تصمیم احراز هویت سازمان و حساب بانکی", "آماده‌سازی و ارسال دستور پرداخت", "لغو دستور پرداخت"]) if (await fm.getByLabel(`${c} — ناظر بیرونی`).isChecked()) throw new Error(`a role made from the auditor may: ${c}`);
await shot(fm, "231-access-2-matrix");
// an action brings its page
await fm.getByLabel("تأیید انواع قرارداد و تعیین پیش‌فرض‌ها — کارشناس مالی").click();
await fm.waitForTimeout(1500); // the box follows the saved matrix
if (!(await fm.getByLabel("دیدن انواع قرارداد — کارشناس مالی").isChecked())) throw new Error("the page did not come with the action");
const fo = await staffPage(b, FO);
await fo.getByRole("link", { name: "انواع قرارداد" }).click();
await fo.getByText("جعاله‌ی داخلی").first().waitFor();
for (const cap of ["ctype.approve", "ctype.view"]) await api(fm, "PUT", "/admin/access/permissions", { role: "finance_officer", cap, granted: null });
await b.close();
console.log("T22 OK: one company's clause changed and approved, the access check, a reading role that cannot act");
