// doc 09 S29: the fund manager administers staff — adds a person, makes a custom role from the analyst's capabilities,
// records a substitute with the delegation letter (the substitute sees whom they stand in for), looks at the chains and
// the separation-of-duty rules, then ends the substitution.
import { ADMIN, browser, page, login, shot } from "./lib.mjs";

const pdf = (name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${name}`) });
const b = await browser();
const fm = await page(b, { width: 1440, height: 900 });
await login(fm, ADMIN, "09350000002");
await fm.goto(`${ADMIN}/access`);
await fm.getByRole("heading", { name: "کارمندان" }).waitFor();
await fm.getByLabel("نام کارمند تازه").fill("کارشناس سرمایه‌گذاری آزمون");
await fm.getByLabel("همراه کارمند تازه").fill("09350000009");
await fm.getByLabel("نقش", { exact: true }).selectOption("tokenisation_officer");
await fm.getByRole("button", { name: "افزودن کارمند" }).click();
await fm.getByText("کارشناس سرمایه‌گذاری آزمون").waitFor();
await shot(fm, "150-staff-users");

await fm.getByRole("tab", { name: "نقش‌ها و مجوزها" }).click();
await fm.getByLabel("نام نقش تازه").fill("کارشناس سرمایه‌گذاری");
await fm.getByLabel("مجوزها از").selectOption("analyst");
await fm.getByRole("button", { name: "ساخت نقش" }).click();
await fm.getByRole("columnheader", { name: "کارشناس سرمایه‌گذاری" }).waitFor();
await shot(fm, "151-staff-matrix");

// a substitute for the analyst: the credit manager, with the delegation letter
await fm.getByRole("tab", { name: "جانشینی" }).click();
await fm.getByLabel("فرد غایب").selectOption({ label: "09350000001" }).catch(async () => {
  const opts = await fm.getByLabel("فرد غایب").locator("option").allTextContents(); throw new Error("options: " + opts.join("|"));
});
await fm.getByLabel("جانشین").selectOption({ label: "09350000004" });
await fm.getByLabel("توضیح").fill("مرخصی سالانه");
await fm.locator("input[type=file]").setInputFiles(pdf("hokm.pdf"));
await fm.getByText("hokm.pdf").waitFor();
await fm.getByRole("button", { name: "ثبت جانشینی" }).click();
await fm.locator(".chip", { hasText: "فعال" }).first().waitFor();
await shot(fm, "152-staff-substitution");

const cm = await page(b, { width: 1440, height: 900 });
await login(cm, ADMIN, "09350000004");
await cm.goto(`${ADMIN}/`);
await cm.getByText("جانشین:").waitFor();
await cm.getByRole("link", { name: "حساب‌های بانکی" }).waitFor({ state: "detached", timeout: 2000 }).catch(() => {});
await shot(cm, "153-substitute-dashboard");

await fm.getByRole("tab", { name: "زنجیره‌های تأیید" }).click();
await fm.getByText("تعیین حد اعتباری").first().waitFor();
await shot(fm, "154-staff-chains");
await fm.getByRole("tab", { name: "تفکیک وظایف" }).click();
await fm.getByText("همیشه فعال").first().waitFor();
await shot(fm, "155-staff-sod");
await fm.getByRole("tab", { name: "جانشینی" }).click();
await fm.getByRole("button", { name: "پایان" }).first().click();
await fm.getByText("پایان یافت").first().waitFor();
console.log("T15 OK");
await b.close();
