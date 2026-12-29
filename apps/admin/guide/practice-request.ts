/** The request practice's coaching: which recorded state belongs to whom, and what to say there (doc 11). */
interface Part { /** the recorded states of this part */ n: number; text: string; target?: string }
export interface RequestStep { role: string; title: string; intro: string; parts: Part[]; /** shown when the person's work is done */ after: string; page?: string }
const card = (h: string) => `main [data-title="${h}"]`;

export const REQUEST_STEPS: RequestStep[] = [
  { role: "analyst", title: "بررسی درخواست", intro: "شرکت کاربرگ را فرستاده و کار «بررسی کاربرگ» در داشبورد شماست. روی عنوان آن بزنید.",
    parts: [
      { n: 1, target: card("غربالگری"), text: "غربالگری: کاربرگ و مدارک را ببینید. همه‌چیز کامل است؛ نتیجه را «تأیید» بگذارید و «ثبت نتیجه» را بزنید. اگر چیزی ناقص بود، همین‌جا با توضیح برمی‌گرداندید." },
      { n: 1, target: card("بررسی حد طرح"), text: "بررسی حد: برای Ra و Re عددی بین ۰ و ۱ بنویسید (مثلاً ۰٫۸)، دلیل را بنویسید و «سنجش با حد» را بزنید. شرکت این ضریب‌ها را نمی‌بیند." },
      { n: 1, target: card("بازدید طرح"), text: "بازدید: چون پرونده‌ی اعتباری بازدید تازه دارد، می‌توانید از همان استفاده کنید. بازدید را ثبت و درخواست را به کمیته بفرستید." },
    ], after: "درخواست به کمیته رفت و از فهرست کارهای شما بیرون آمد. حالا نوبت مدیر صندوق است؛ لازم نیست خبرش کنید." },
  { role: "fund_manager", title: "مصوبه‌ی کمیته", intro: "کار کمیته در داشبورد شما نشسته است. آن را باز کنید.",
    parts: [{ n: 1, target: card("مصوبه‌ی کمیته"), text: "مبلغ مصوب را بنویسید (مثلاً ۵۰۰٬۰۰۰٬۰۰۰ تومان). عددهای قرارداد نمونه پر شده است؛ قسط‌ها و تنفس را ببینید. یک وثیقه (چک) را با مبلغ تیک بزنید و مصوبه را ثبت کنید. این اعداد در قرارداد قفل می‌شود." }],
    after: "مصوبه ثبت شد و سامانه قرارداد را با همین اعداد ساخت. تنظیم آن با کارشناس است." },
  { role: "analyst", title: "تنظیم قرارداد", intro: "کار «تنظیم قرارداد» برای شما آمده است. آن را باز کنید.",
    parts: [
      { n: 2, target: 'main input[aria-invalid="true"]', text: "فیلدهای زرد خالی است. این شرکت ضامن سوم ندارد؛ در همان بخش «خالی‌های این بخش: ندارد (—)» را بزنید، سپس «ذخیره و ساخت نسخه‌ی Word»." },
      { n: 1, target: card("تنظیم قرارداد"), text: "نسخه‌ی Word ساخته شد. با «متن و چاپ» قرارداد کامل را بخوانید و برگردید، بعد «ارسال برای تأیید» را بزنید." },
    ], after: "قرارداد برای مدیر اعتبارات فرستاده شد. خودتان نمی‌توانید قرارداد خود را تأیید کنید." },
  { role: "credit_manager", title: "تأیید قرارداد", intro: "یک قرارداد منتظر تأیید شماست.",
    parts: [{ n: 1, target: card("تأیید قرارداد"), text: "متن را با «متن و چاپ» بخوانید. اگر ایرادی بود، توضیح می‌نویسید و برمی‌گردانید؛ حالا «تأیید و ارسال برای امضا» را بزنید." }],
    after: "شرکت همان نسخه را دید و با رمز پیامکی تأیید کرد. حالا کارشناس زمان امضای حضوری را پیشنهاد می‌دهد." },
  { role: "analyst", title: "امضای حضوری", intro: "شرکت قرارداد را پذیرفت. زمان حضور را پیشنهاد دهید.",
    parts: [
      { n: 1, target: card("پیشنهاد زمان امضای حضوری"), text: "دو زمان در روزهای کاری آینده بنویسید و برای شرکت بفرستید. روزهای تعطیل پذیرفته نمی‌شود." },
      { n: 1, target: card("امضای حضوری و تحویل وثایق"), text: "شرکت یکی از زمان‌ها را انتخاب کرد و آمد. پس از امضا و تحویل گرفتن چک، «قرارداد امضا و وثایق تحویل شد» را بزنید. چک در دفتر تضامین ثبت می‌شود." },
    ], after: "قرارداد نهایی شد. نوبت پول است: کارشناس مالی دستور پرداخت را می‌سازد." },
  { role: "finance_officer", title: "دستور پرداخت", intro: "کار «دستور پرداخت» برای شما آمده است.",
    parts: [{ n: 1, target: "button:ثبت دستور پرداخت", text: "مبلغ و شبای تأییدشده‌ی شرکت از پیش آمده است. ببینید و «ثبت دستور پرداخت» را بزنید." }],
    after: "دستور منتظر تأیید مدیر مالی یا مدیر صندوق است. هنوز پولی جابه‌جا نشده است." },
  { role: "finance_manager", title: "تأیید پرداخت", intro: "دستور پرداخت در صفحه‌ی «پرداخت‌های پس از قرارداد» منتظر شماست.", page: "/payouts",
    parts: [{ n: 1, target: "button:تأیید", text: "مبلغ و شبا را ببینید و «تأیید» را بزنید. رمز می‌خواهد؛ در تمرین هر شش رقمی پذیرفته است." }],
    after: "پرداخت تأیید شد. فرستادن به بانک با کارشناس مالی است." },
  { role: "finance_officer", title: "ارسال به بانک", intro: "پرداخت تأیید شده است. درخواست را باز کنید.",
    parts: [{ n: 1, target: "button:ارسال به بانک", text: "«ارسال به بانک» را بزنید و رمز را وارد کنید (هر شش رقم)." }],
    after: "پول به حساب شرکت نشست، قسط‌ها ثبت شد و شرکت اعلان گرفت. یک درخواست را از اول تا آخر پیش بردید: شش نقش، و هیچ‌کس کار خودش را تأیید نکرد." },
];

/** Where a recorded state is in the practice. Each person's states end with one «rest» state. */
export function stepAt(at: number) {
  let n = at;
  for (const [index, step] of REQUEST_STEPS.entries()) {
    const own = step.parts.reduce((a, p) => a + p.n, 0);
    if (n <= own) {
      const rest = n === own; let k = n;
      const part = step.parts.find((p) => (k < p.n ? true : ((k -= p.n), false))) ?? step.parts[step.parts.length - 1];
      return { step, index, part, rest, last: index === REQUEST_STEPS.length - 1 };
    }
    n -= own + 1;
  }
  return { step: REQUEST_STEPS[REQUEST_STEPS.length - 1], index: REQUEST_STEPS.length - 1, part: REQUEST_STEPS[REQUEST_STEPS.length - 1].parts[0], rest: true, last: true };
}
/** How many recorded states the coaching expects; a test compares it with the recording. */
export const REQUEST_STATES = REQUEST_STEPS.reduce((a, s) => a + s.parts.reduce((x, p) => x + p.n, 0) + 1, 0);
