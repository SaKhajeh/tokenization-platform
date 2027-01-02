/**
 * Notifications (PRD M17). Written inside the business transaction, so a notification exists iff the event happened.
 * In-app rows for every recipient; important events also queue an SMS, sent by the worker through Jibit
 * (production needs one pre-approved Jibit pattern per event key; dev uses the in-memory sender).
 */
import { OUTSIDE_WAY_FA, type OutsideWay, formatJalali, VISIT_INSTRUCTIONS_FA, formatMoney, jalaliText, toPersianDigits } from "@tp/domain";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { DB, type Db, type Queryable } from "../db/db.js";
import { uuidv7 } from "../common/ids.js";
import { SMS, type MessageSender } from "../integrations/providers.js";
import type { OrgRole } from "../common/context.js";
import { Errors } from "../common/errors.js";

/** Amounts are kept in rials and shown in toman, as on every screen. */
const money = (v: unknown) => { try { return formatMoney(BigInt(String(v)), { withUnit: false }); } catch { return String(v); } };
const fa = (v: unknown) => toPersianDigits(String(v ?? ""));

type Tpl = { title: string; body: (p: any) => string; sms?: boolean; link?: (p: any) => string };

/** Farsi texts per event. Keep SMS texts short (one segment where possible). */
export const TEMPLATES = {
  "kyb.approved": { title: "احراز هویت شرکت تأیید شد", body: () => "احراز هویت شرکت تأیید شد. اکنون می‌توانید حساب بانکی ثبت کنید و واریز انجام دهید.", sms: true, link: () => "/kyb" },
  "kyb.rejected": { title: "احراز هویت شرکت رد شد", body: (p) => `درخواست احراز هویت رد شد. دلیل: ${p.reason}`, sms: true, link: () => "/kyb" },
  "kyb.info_requested": { title: "نیاز به اطلاعات تکمیلی", body: (p) => `برای احراز هویت شرکت اطلاعات تکمیلی لازم است: ${p.reason}`, sms: true, link: () => "/kyb" },
  "kyb.expiring": { title: "احراز هویت به‌زودی منقضی می‌شود", body: (p) => `اعتبار احراز هویت شرکت ${fa(p.days)} روز دیگر تمام می‌شود. لطفاً تمدید کنید.`, sms: true, link: () => "/kyb" },
  "kyb.expired": { title: "احراز هویت منقضی شد", body: () => "اعتبار احراز هویت شرکت تمام شد. تا تمدید، واریز و سرمایه‌گذاری جدید ممکن نیست.", sms: true, link: () => "/kyb" },
  "wallet.registered": { title: "هویت دیجیتال ثبت شد", body: () => "هویت دیجیتال شرکت روی بلاکچین ثبت شد.", link: () => "/wallet" },
  "bank_account.verified": { title: "حساب بانکی تأیید شد", body: (p) => `حساب ${p.iban_tail} تأیید شد.`, link: () => "/bank" },
  "bank_account.rejected": { title: "حساب بانکی رد شد", body: (p) => `حساب ${p.iban_tail} تأیید نشد. دلیل: ${p.reason}`, sms: true, link: () => "/bank" },
  "deposit.credited": { title: "واریز ثبت شد", body: (p) => `مبلغ ${money(p.amount)} تومان به موجودی شما اضافه شد.`, sms: true, link: () => "/wallet" },
  "deposit.held": { title: "واریز در انتظار بررسی", body: (p) => `واریز ${money(p.amount)} تومانی در حال بررسی است.`, sms: true, link: () => "/wallet" },
  "deposit.refunded": { title: "واریز برگشت داده شد", body: (p) => `واریز ${money(p.amount)} تومانی به حساب مبدأ برگشت داده شد.`, sms: true, link: () => "/wallet" },
  "applicant.approved": { title: "شرکت به‌عنوان متقاضی تأمین مالی تأیید شد", body: () => "شرکت شما تأیید شد و می‌تواند درخواست تأمین مالی برای طرح‌های خود ثبت کند.", sms: true, link: () => "/kyb" },
  "applicant.rejected": { title: "درخواست متقاضی رد شد", body: (p) => `درخواست شما برای ثبت به‌عنوان متقاضی تأمین مالی رد شد. دلیل: ${p.reason}`, sms: true, link: () => "/kyb" },
  "applicant.info_requested": { title: "اطلاعات تکمیلی لازم است", body: (p) => `برای بررسی درخواست متقاضی اطلاعات تکمیلی لازم است: ${p.reason}`, sms: true, link: () => "/kyb" },
  "withdrawal.approval_needed": { title: "برداشت در انتظار تأیید شما", body: (p) => `درخواست برداشت ${money(p.amount)} تومان منتظر تأیید شماست.`, link: (p) => "/wallet?tab=withdraw" },
  "withdrawal.completed": { title: "برداشت انجام شد", body: (p) => `مبلغ ${money(p.amount)} تومان به حساب ${p.iban_tail} واریز شد.`, sms: true, link: (p) => "/wallet?tab=withdraw" },
  "withdrawal.failed": { title: "برداشت انجام نشد", body: (p) => `برداشت ${money(p.amount)} تومانی انجام نشد و مبلغ به موجودی شما برگشت. ${p.reason ?? ""}`.trim(), sms: true, link: (p) => "/wallet?tab=withdraw" },
  "withdrawal.cancelled": { title: "برداشت لغو شد", body: (p) => `درخواست برداشت ${money(p.amount)} تومانی لغو شد و مبلغ به موجودی برگشت.`, link: (p) => "/wallet?tab=withdraw" },
  "withdrawal.reverted": { title: "برداشت برگشت خورد", body: (p) => `واریز ${money(p.amount)} تومانی از سوی بانک برگشت خورد و مبلغ به موجودی شما بازگشت.`, sms: true, link: (p) => "/wallet?tab=withdraw" },
  "application.approval_needed": { title: "درخواست در انتظار تأیید شما", body: (p) => `درخواست ${p.no} برای ارسال به صندوق منتظر تأیید شماست.`, link: (p) => `/applications/${p.id}` },
  "application.submitted": { title: "درخواست ارسال شد", body: (p) => `درخواست ${p.no} به صندوق ارسال شد.`, link: (p) => `/applications/${p.id}` },
  "application.screening_started": { title: "بررسی درخواست آغاز شد", body: (p) => `بررسی اولیه درخواست ${p.no} آغاز شد.`, link: (p) => `/applications/${p.id}` },
  "application.returned": { title: "درخواست برای اصلاح برگشت خورد", body: (p) => `درخواست ${p.no} برای اصلاح برگشت داده شد (${fa(p.items)} مورد).`, sms: true, link: (p) => `/applications/${p.id}` },
  "application.passed_screening": { title: "بررسی اولیه تأیید شد", body: (p) => `درخواست ${p.no} از بررسی اولیه عبور کرد و وارد اعتبارسنجی شد.`, sms: true, link: (p) => `/applications/${p.id}` },
  "application.rejected": { title: "درخواست رد شد", body: (p) => `درخواست ${p.no} رد شد. دلیل: ${p.reason}`, sms: true, link: (p) => `/applications/${p.id}` },
  "application.payment_required": {
    title: "صورت‌حساب خدمات ارزیابی صادر شد", sms: true, link: (p) => `/applications/${p.id}`,
    body: (p) => `درخواست ${p.no} از بررسی اولیه عبور کرد. برای شروع اعتبارسنجی، صورت‌حساب ${p.invoice_no} به مبلغ ${p.amount} را پرداخت کنید.`,
  },
  "case.opened": {
    title: "پرونده‌ی اعتباری شما باز شد", link: () => "/case",
    body: (p) => `پرونده‌ی ${p.no} باز شد و با اطلاعات ثبت‌نام پیش‌پر شده است. برای دریافت حد اعتباری، فرم، صورت‌های مالی و مدارک را تکمیل کنید.`,
  },
  "case.submitted": { title: "پرونده ارسال شد", body: (p) => `پرونده‌ی ${p.no} برای بررسی صندوق ارسال شد.`, link: () => "/case" },
  "case.returned": {
    title: "پرونده برای اصلاح برگشت داده شد", sms: true, link: () => "/case",
    body: (p) => `پرونده‌ی ${p.no}: ${fa(p.items)} مورد نیاز به اصلاح یا تکمیل دارد. پیام کارشناس کنار هر مورد آمده است.`,
  },
  "case.documents_complete": { title: "مدارک پرونده کامل شد", body: (p) => `مدارک پرونده‌ی ${p.no} تأیید شد. گام بعد بازدید و تطبیق ارقام مالی است.`, link: () => "/case" },
  "case.kyb_update_needed": {
    title: "به‌روزرسانی اطلاعات سازمان", link: () => "/kyb",
    body: (p) => `در پرونده‌ی ${p.no} اطلاعات هویتی کلیدی (نام، نوع شرکت یا صاحبان امضا) تغییر کرد؛ لطفاً پروفایل سازمان را هم به‌روز کنید تا احراز هویت دوباره انجام شود.`,
  },
  "case.message": { title: "پیام کارشناس صندوق", link: () => "/case", body: (p) => `پیام تازه درباره‌ی «${p.target}» در پرونده‌ی ${p.no}.` },
  "case.internal_note": { title: "یادداشت داخلی برای شما", link: (p) => `/admin/cases/${p.case_id}`, body: (p) => `یادداشت داخلی درباره‌ی «${p.target}» در پرونده‌ی ${p.no}.` },
  "case.applicant_reply": { title: "پاسخ متقاضی", link: (p) => `/admin/cases/${p.case_id}`, body: (p) => `متقاضی درباره‌ی «${p.target}» در پرونده‌ی ${p.no} پاسخ داد.` },
  "ticket.message": { title: "پیام تازه در تیکت", sms: true, link: (p) => `/tickets/${p.id}`, body: (p) => `تیکت ${p.no} («${p.subject}»): پیام تازه دارید.` },
  "ticket.staff_message": { title: "پیام تازه در تیکت", link: (p) => `/admin/tickets/${p.id}`, body: (p) => `تیکت ${p.no} («${p.subject}») منتظر پاسخ صندوق است.` },
  "ticket.escalated": { title: "تیکت بی‌پاسخ", link: (p) => `/admin/tickets/${p.id}`, body: (p) => `تیکت ${p.no} («${p.subject}») از زمان هدف پاسخ گذشته است.` },
  "case.visit_proposed": {
    title: "زمان بازدید پیشنهاد شد", sms: true, link: () => "/case",
    body: (p) => `صندوق برای بازدید از شرکت (پرونده‌ی ${p.no}) تاریخ ${formatJalali(String(p.date))} ساعت ${fa(p.time)} را پیشنهاد داده است. لطفاً در برنامه تأیید کنید یا زمان دیگری بخواهید. ${VISIT_INSTRUCTIONS_FA}`,
  },
  "case.visit_confirmed": { title: "بازدید تأیید شد", link: (p) => `/admin/cases/${p.case_id}`, body: (p) => `متقاضی بازدید پرونده‌ی ${p.no} در ${jalaliText(String(p.date))} ساعت ${fa(p.time)} را تأیید کرد.` },
  "case.visit_reminder": {
    title: "یادآوری بازدید فردا", sms: true, link: () => "/case",
    body: (p) => `بازدید پرونده‌ی ${p.no} فردا ساعت ${fa(p.time)} است. اصل اجازه‌نامه‌های استعلام و گواهی‌های امضا را آماده‌ی تحویل کنید.`,
  },
  "case.limit_issued": { title: "حد اعتباری شما تعیین شد", sms: true, link: () => "/limit", body: (p) => `حد اعتباری پرونده‌ی ${p.no} تعیین شد. جزئیات را در برنامه ببینید.` },
  "case.limit_adjusted": { title: "حد اعتباری شما به‌روز شد", sms: true, link: () => "/limit", body: () => "صندوق حد اعتباری شرکت را بازنگری کرد. حد جدید را در برنامه ببینید." },
  "case.declined": { title: "نتیجه‌ی بررسی پرونده", sms: true, link: () => "/limit", body: (p) => `صندوق برای پرونده‌ی ${p.no} حد اعتباری تعیین نکرد. ${p.note}` },
  "case.limit_expired": { title: "اعتبار حد اعتباری به پایان رسید", sms: true, link: () => "/limit", body: (p) => `اعتبار حد اعتباری پرونده‌ی ${p.no} به پایان رسید؛ برای تمدید، پرونده را به‌روز کنید.` },
  "case.closed_inactive": { title: "پرونده بسته شد", sms: true, link: () => "/case", body: (p) => `پرونده‌ی ${p.no} به دلیل ${fa(p.days)} روز بدون فعالیت بسته شد.` },
  "invoice.paid": { title: "صورت‌حساب پرداخت شد", body: (p) => `صورت‌حساب ${p.no} به مبلغ ${p.amount} پرداخت شد.`, link: (p) => "/wallet?tab=history" },
  "service.inquiry_done": { title: "خدمات قابل دریافت شما مشخص شد", sms: true, link: () => "/services/inquiry", body: (p) => `صندوق اطلاعات شرکت را بررسی کرد؛ ${fa(p.n)} خدمت برای شما باز شد.` },
  "service.inquiry_declined": { title: "نتیجه‌ی بررسی غزال", sms: true, link: () => "/services/inquiry", body: (p) => `در حال حاضر خدمتی برای شرکت باز نشد. ${p.message}` },
  "service.debt_scoring": { title: "حد اعتباری با درخواست خرید دین می‌خواند", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `درخواست ${p.no} برای امتیازدهی به کارشناس صندوق رفت.` },
  "contract.published": { title: "قرارداد آماده‌ی تأیید شماست", sms: true, link: (p) => (p.link ? String(p.link) : `/services/requests/${p.id}`), body: (p) => `قرارداد درخواست ${p.no} آماده است؛ آن را بخوانید و با رمز پیامکی تأیید کنید.` },
  "contract.slots": { title: "زمان امضای حضوری را انتخاب کنید", sms: true, link: (p) => (p.link ? String(p.link) : `/services/requests/${p.id}`), body: (p) => `کارشناس صندوق برای امضای حضوری درخواست ${p.no} چند زمان پیشنهاد داد.` },
  "framework.active": { title: "قرارداد دفعات فعال شد", sms: true, link: () => "/services", body: (p) => `قرارداد دفعات شما با سقف ${money(p.ceiling)} تومان فعال شد.` },
  "guarantee.deposit_due": { title: "ودیعه و کارمزد ضمانت‌نامه", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `برای صدور ضمانت‌نامه‌ی ${p.no}، ودیعه (${money(p.deposit)} تومان) و کارمزد (${money(p.fee)} تومان) را از کیف پول بپردازید.` },
  "guarantee.issued": { title: "ضمانت‌نامه صادر شد", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `ضمانت‌نامه‌ی شماره‌ی ${p.gno} برای درخواست ${p.no} صادر شد؛ اصل آن را نماینده‌ی شما دریافت می‌کند.` },
  "guarantee.returned": { title: "ودیعه‌ی ضمانت‌نامه آزاد شد", sms: true, link: () => "/wallet", body: (p) => `ضمانت‌نامه‌ی ${p.gno} برگشت داده شد و ${money(p.deposit)} تومان ودیعه به موجودی شما برگشت.` },
  "payout.sent": { title: "پرداخت انجام شد", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `مبلغ ${money(p.amount)} تومان برای درخواست ${p.no} به حساب شما واریز شد (کد پیگیری ${p.track}).` },
  "repayment.due": { title: "یادآوری قسط", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `${p.what} درخواست ${p.no} به مبلغ ${money(p.amount)} تومان در ${jalaliText(String(p.date))} سررسید می‌شود. اگر چک داده‌اید، موجودی حساب را تأمین کنید.` },
  "repayment.overdue": { title: "قسط سررسیدگذشته", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `${p.what} درخواست ${p.no} به مبلغ ${money(p.amount)} تومان ${fa(p.days)} روز از سررسید گذشته است و وجه التزام تأخیر به آن تعلق می‌گیرد.` },
  "repayment.cheque_bounced": { title: "چک قسط برگشت خورد", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `چک ${money(p.amount)} تومانی درخواست ${p.no} برگشت خورد: ${p.reason}. قسط را از کیف پول بپردازید یا با صندوق هماهنگ کنید.` },
  "loan.called": { title: "کل بدهی حال شد", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `صندوق طبق قرارداد، کل بدهی درخواست ${p.no} (${money(p.amount)} تومان) را حال کرد. مهلت پرداخت: ${jalaliText(String(p.date))}. دلیل: ${p.reason}` },
  "addendum.published": { title: "الحاقیه‌ی قرارداد آماده‌ی تأیید شماست", sms: true, link: (p) => `/contracts/${p.id}`, body: (p) => `الحاقیه‌ی شماره‌ی ${p.seq} قرارداد ${p.no} («${p.title}») برای شما فرستاده شد. آن را بخوانید و با رمز پیامکی تأیید کنید، یا اگر نمی‌پذیرید دلیل را بنویسید.` },
  "addendum.slots": { title: "زمان امضای حضوری الحاقیه را انتخاب کنید", sms: true, link: (p) => `/contracts/${p.id}`, body: (p) => `کارشناس صندوق برای امضای حضوری الحاقیه‌ی شماره‌ی ${p.seq} قرارداد ${p.no} چند زمان پیشنهاد داد.` },
  "addendum.final": { title: "الحاقیه نافذ شد", sms: true, link: (p) => `/contracts/${p.id}`, body: (p) => `الحاقیه‌ی شماره‌ی ${p.seq} قرارداد ${p.no} («${p.title}») نافذ شد.` },
  "addendum.cancelled": { title: "الحاقیه لغو شد", link: (p) => `/contracts/${p.id}`, body: (p) => `صندوق الحاقیه‌ی شماره‌ی ${p.seq} قرارداد ${p.no} را لغو کرد؛ کاری لازم نیست.` },
  "loan.opened": { title: "بدهی و قسط‌های شما ثبت شد", sms: true, link: (p) => String(p.link), body: (p) => `وجوه درخواست ${p.no} پرداخت شد. بازپرداخت در ${fa(p.n)} قسط است؛ قسط اول ${money(p.amount)} تومان، سررسید ${jalaliText(String(p.date))}. همه‌ی قسط‌ها در صفحه‌ی درخواست آمده است.` },
  "loan.offer": { title: "پیشنهاد زمان‌بندی تازه‌ی اقساط", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `صندوق برای مانده‌ی بدهی درخواست ${p.no} ${fa(p.n)} قسط تازه پیشنهاد داده است. آن را ببینید و پاسخ دهید.` },
  "loan.waived": { title: "بخشش وجه التزام تأخیر", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `${money(p.amount)} تومان از وجه التزام تأخیر درخواست ${p.no} بخشیده شد.` },
  "repayment.recorded": { title: "پرداخت شما ثبت شد", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `صندوق پرداخت ${money(p.amount)} تومان شما در ${jalaliText(String(p.date))} (${OUTSIDE_WAY_FA[p.way as OutsideWay]}) را برای بدهی درخواست ${p.no} ثبت کرد.` },
  "repayment.refinanced": { title: "بدهی از محل تسهیلات تازه پرداخت شد", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `${money(p.amount)} تومان از تسهیلات تازه‌ی ${p.from} بابت بدهی درخواست ${p.no} برداشته شد؛ این مبلغ به حساب بانکی واریز نمی‌شود.` },
  "repayment.settled": { title: "تسهیلات تسویه شد", sms: true, link: (p) => String(p.link ?? `/services/requests/${p.id}`), body: (p) => `بدهی درخواست ${p.no} کامل پرداخت شد؛ حد اعتباری شما آزاد شد. وثایق پس از پایان همه‌ی تعهداتی که پشتوانه‌ی آن‌هاست بازگردانده می‌شود.` },
  "debt.cheque_bounced": { title: "چک خریداری‌شده برگشت خورد", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `چک ${p.issuer} به مبلغ ${money(p.amount)} تومان در درخواست ${p.no} برگشت خورد: ${p.reason}. کارشناس صندوق با شما تماس می‌گیرد.` },
  "stage.open": { title: "مرحله‌ی بعدی پرداخت", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `${money(p.left)} تومان از مبلغ مصوب درخواست ${p.no} مانده است؛ با پیشرفت طرح، گزارش بفرستید و مرحله‌ی بعد را درخواست کنید.` },
  "stage.returned": { title: "درخواست پرداخت: رفع نقص", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `درخواست مرحله‌ی بعدی پرداخت ${p.no} برگشت: ${p.reason}` },
  "stage.approved": { title: "مرحله‌ی بعدی پرداخت تأیید شد", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `پرداخت ${money(p.amount)} تومان برای درخواست ${p.no} تأیید شد و به واحد مالی رفت.` },
  "stage.closed": { title: "پایان پرداخت‌های تسهیلات", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `صندوق پرداخت مرحله‌های باقی‌مانده‌ی درخواست ${p.no} را پایان داد: ${p.reason}` },
  "debt.rate_set": { title: "چک‌ها را ثبت کنید", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `نرخ خرید دین درخواست ${p.no} تعیین شد؛ تصویر و مشخصات چک‌ها را ثبت کنید.` },
  "debt.cheques_reviewed": { title: "نتیجه‌ی بررسی چک‌ها", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => p.fix ? `${fa(p.fix)} چک درخواست ${p.no} نیاز به اصلاح دارد.` : `چک‌های درخواست ${p.no} تأیید شد؛ قرارداد تهیه می‌شود.` },
  "service.worksheet_open": { title: "حد اعتباری با درخواست شما می‌خواند", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `برای درخواست ${p.no}، کاربرگ را کامل کنید.` },
  "service.limit_short": { title: "حد اعتباری کمتر از درخواست است", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `حد اعتباری برای درخواست ${p.no} کافی نیست؛ یکی از راه‌های ادامه را انتخاب کنید.` },
  "application.committee_approved": { title: "تصویب در کمیته", sms: true, link: () => "/financing", body: (p) => `درخواست ${p.no} در کمیته‌ی صندوق تصویب شد؛ شرایط انتشار را کارشناس صندوق تهیه می‌کند.` },
  "application.committee_rejected": { title: "نتیجه‌ی کمیته", sms: true, link: () => "/financing", body: (p) => `درخواست ${p.no} در کمیته تصویب نشد. ${p.note}` },
  "offering.published": { title: "فرصت شما منتشر شد", sms: true, link: () => "/opportunities", body: (p) => `فرصت ${p.code} («${p.title}») برای پذیره‌نویسی منتشر شد.` },
  "offering.cancelled": { title: "فرصت لغو شد", sms: true, link: (p) => `/applications/${p.id}`, body: (p) => `فرصت ${p.code} برای درخواست ${p.no} لغو شد: ${p.why}. صندوق درباره‌ی فرصت تازه یا پایان درخواست تصمیم می‌گیرد.` },
  "application.closed": { title: "درخواست پایان یافت", sms: true, link: (p) => `/applications/${p.id}`, body: (p) => `درخواست ${p.no} بدون تأمین مالی پایان یافت: ${p.reason}. حد اعتباری شما آزاد شد؛ اگر وثیقه‌ای داده‌اید بازگردانده می‌شود.` },
  "service.ended": { title: "درخواست پایان یافت", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `صندوق به درخواست ${p.no} پیش از پرداخت پایان داد: ${p.reason}. حد اعتباری شما آزاد شد؛ اگر وثیقه‌ای داده‌اید بازگردانده می‌شود.` },
  "offering.closed": { title: "پذیره‌نویسی بسته شد", sms: true, link: () => "/opportunities", body: (p) => `پذیره‌نویسی ${p.code} بسته شد؛ مبلغ جمع‌شده ${money(p.raised)} تومان.` },
  "subscription.approval_needed": { title: "پذیره‌نویسی منتظر تأیید", body: (p) => `پذیره‌نویسی ${money(p.amount)} تومانی در ${p.code} منتظر تأیید شماست.`, link: (p) => `/opportunities/${p.code}` },
  "subscription.released": { title: "مبلغ پذیره‌نویسی برگشت", sms: true, link: () => "/wallet", body: (p) => `فرصت ${p.code} منتشر نشد؛ ${money(p.amount)} تومان به موجودی شما برگشت.` },
  "series.issued": { title: "اوراق طرح شما منتشر شد", sms: true, link: () => "/financing", body: (p) => `${p.code}: ${money(p.amount)} تومان جمع شد؛ پرداخت به حساب شرکت پس از تأیید صندوق انجام می‌شود. سررسید: ${p.maturity}` },
  "series.units_issued": { title: "واحدها به نام شما صادر شد", link: () => "/wallet?tab=investments", body: (p) => `${fa(p.units)} واحد از ${p.code} روی زنجیره به نام شرکت شما صادر شد.` },
  "disbursement.completed": { title: "وجوه تأمین مالی واریز شد", sms: true, link: () => "/financing", body: (p) => `${money(p.amount)} تومان به حساب شرکت واریز شد.` },
  "payout.credited": { title: "واریز سود و اصل", sms: true, link: () => "/wallet", body: (p) => `${money(p.amount)} تومان از ${p.code} به موجودی شما واریز شد.` },
  "worksheet.returned": { title: "کاربرگ برای رفع نقص برگشت", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `درخواست ${p.no}: ${fa(p.n)} مورد برای اصلاح؛ پس از اصلاح دوباره بفرستید.` },
  "worksheet.rejected": { title: "نتیجه‌ی درخواست", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `درخواست ${p.no} پذیرفته نشد. ${p.note}` },
  "worksheet.approved": { title: "مصوبه‌ی کمیته", sms: true, link: (p) => `/services/requests/${p.id}`, body: (p) => `درخواست ${p.no} با مبلغ ${money(p.amount)} تومان تصویب شد؛ قرارداد را کارشناس صندوق تهیه می‌کند و برای تأیید به شما اعلام می‌شود.` },
  "vp.registered": { title: "معرفی‌نامه‌ی معاونت علمی و فناوری", sms: true, link: () => "/services/vp", body: (p) => `معرفی‌نامه‌ی معاونت علمی و فناوری (شماره‌ی ${p.no}) برای شرکت شما در صندوق ثبت شد. ادامه‌ی فرایند را در سامانه ببینید.` },
  "vp.short_returned": { title: "پرونده‌ی کوتاه: رفع نقص", sms: true, link: () => "/services/vp", body: (p) => `پرونده‌ی کوتاه نامه‌ی ${p.no} برای رفع نقص برگشت: ${p.note}` },
  "vp.short_approved": { title: "پرونده‌ی کوتاه تأیید شد", sms: true, link: () => "/services/vp", body: (p) => `پرونده‌ی کوتاه نامه‌ی ${p.no} تأیید شد.` },
  "vp.improver_accepted": { title: "بهبوددهنده پذیرفته شد", sms: true, link: () => "/services/vp", body: (p) => `بهبوددهنده‌ی اعتباری نامه‌ی ${p.no} پذیرفته شد.` },
  "vp.improver_returned": { title: "بهبوددهنده: اصلاح لازم است", sms: true, link: () => "/services/vp", body: (p) => `بهبوددهنده‌ی اعتباری نامه‌ی ${p.no} پذیرفته نشد: ${p.note} پیش از پایان مهلت دوباره معرفی کنید.` },
  "vp.improver_due": { title: "مهلت معرفی بهبوددهنده", sms: true, link: () => "/services/vp", body: (p) => `برای نامه‌ی ${p.no}، بهبوددهنده‌ی اعتباری را تا ${p.date} معرفی کنید؛ در غیر این صورت درخواست رد می‌شود.` },
  "vp.rejected": { title: "نامه‌ی معاونت رد شد", sms: true, link: () => "/services/vp", body: (p) => `درخواست معرفی‌شده با نامه‌ی ${p.no} رد شد. ${p.reason} صندوق رد را به معاونت اعلام می‌کند.` },
  "vp.cancelled": { title: "نامه‌ی معاونت لغو شد", sms: true, link: () => "/services/vp", body: (p) => `نامه‌ی ${p.no} در صندوق لغو شد: ${p.reason}` },
  "consultation.confirmed": { title: "وقت مشاوره تأیید شد", sms: true, link: () => "/services/consult", body: (p) => `وقت مشاوره‌ی ${p.no} برای ${p.when} تأیید شد.${p.note ? ` ${p.note}` : ""}` },
  "consultation.cancelled": { title: "وقت مشاوره لغو شد", sms: true, link: () => "/services/consult", body: (p) => `وقت مشاوره‌ی ${p.no} (${p.when}) از سوی صندوق لغو شد: ${p.reason} می‌توانید وقت دیگری بگیرید.` },
  "consultation.cancelled_by_company": { title: "لغو وقت مشاوره", sms: false, link: () => "/consultations", body: (p) => `شرکت وقت مشاوره‌ی ${p.no} (${p.when}) را لغو کرد.` },
  "consultation.reminder": { title: "یادآوری جلسه‌ی مشاوره", sms: true, link: () => "/services/consult", body: (p) => `یادآوری: جلسه‌ی مشاوره‌ی ${p.no} فردا، ${p.when}.` },
  "investment.more_docs": { title: "درخواست سرمایه‌گذاری: مدارک بیشتر", sms: true, link: () => "/services/invest", body: (p) => `برای درخواست ${p.no} صندوق اطلاعات بیشتری خواسته است: ${p.note}` },
  "investment.scoring": { title: "درخواست سرمایه‌گذاری: اعتبارسنجی", sms: true, link: () => "/case", body: (p) => `برای ادامه‌ی درخواست ${p.no}، پرونده‌ی اعتباری را تکمیل کنید.` },
  "investment.crowdfunding": { title: "تأمین مالی جمعی برای شما باز شد", sms: true, link: () => "/financing", body: (p) => `صندوق درخواست ${p.no} را برای تأمین مالی جمعی انتخاب کرد؛ درخواست تأمین مالی را ثبت کنید.` },
  "investment.rejected": { title: "نتیجه‌ی درخواست سرمایه‌گذاری", sms: true, link: () => "/services/invest", body: (p) => `درخواست ${p.no} در این مرحله پذیرفته نشد. ${p.note}` },
  "application.expired": { title: "درخواست منقضی شد", body: (p) => `درخواست ${p.no} به دلیل عدم فعالیت منقضی شد.`, link: (p) => `/applications/${p.id}` },
} satisfies Record<string, Tpl>;
export type EventKey = keyof typeof TEMPLATES;

export interface Recipients {
  userIds?: string[];
  /** Active members of this org (optionally only these roles). */
  orgId?: string;
  orgRoles?: OrgRole[];
}

@Injectable()
export class NotificationsService {
  private readonly log = new Logger("notifications");

  constructor(@Inject(DB) private readonly db: Db, @Inject(SMS) private readonly sms: MessageSender) {}

  /**
   * `action`: a notice that asks the company to do something (doc 10 C12) carries a key; `done()` ticks every open
   * notice with that key once the action is taken, whoever took it.
   */
  async notify(q: Queryable, input: { to: Recipients; event: EventKey; params?: Record<string, unknown>; orgId?: string | null; dedupeKey?: string; action?: string }) {
    const tpl: Tpl = TEMPLATES[input.event];
    const p = input.params ?? {};
    const ids = new Set(input.to.userIds ?? []);
    if (input.to.orgId) {
      const r = await q.query(
        `select user_id from org_members where org_id = $1 and status = 'active' and ($2::text[] is null or role = any($2::text[]))`,
        [input.to.orgId, input.to.orgRoles ?? null],
      );
      for (const row of r.rows) ids.add(row.user_id);
    }
    const orgId = input.orgId ?? input.to.orgId ?? null;
    const body = tpl.body(p);
    for (const userId of ids) {
      const id = uuidv7();
      const ins = await q.query(
        `insert into notifications (id, user_id, org_id, event_key, title, body, link, payload, dedupe_key, action_key)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning id`,
        [id, userId, orgId, input.event, tpl.title, body, tpl.link?.(p) ?? null, JSON.stringify(p), input.dedupeKey ?? null, input.action ?? null],
      );
      if (!ins.rows[0] || !tpl.sms) continue;
      const u = (await q.query(`select mobile from users where id = $1`, [userId])).rows[0];
      if (u?.mobile) {
        await q.query(`insert into sms_outbox (id, notification_id, to_mobile, template, text) values ($1,$2,$3,$4,$5)`, [
          uuidv7(), id, u.mobile, input.event, `${tpl.title}: ${body}`,
        ]);
      }
    }
  }

  /** The action a notice asked for is done: tick it for every member of the org. */
  async done(q: Queryable, orgId: string, action: string) {
    await q.query(`update notifications set done_at = now() where org_id = $1 and action_key = $2 and done_at is null`, [orgId, action]);
  }

  async list(userId: string, unreadOnly: boolean, limit = 50) {
    const r = await this.db.query(
      `select id, org_id, event_key, title, body, link, read_at, created_at, action_key, done_at from notifications
       where user_id = $1 and ($2::boolean = false or read_at is null) order by created_at desc limit $3`,
      [userId, unreadOnly, limit],
    );
    const unread = (await this.db.query(`select count(*)::int as n from notifications where user_id = $1 and read_at is null`, [userId])).rows[0].n;
    return { unread, items: r.rows };
  }

  async markRead(userId: string, id: string) {
    const r = await this.db.query(`update notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2 returning id`, [id, userId]);
    if (!r.rows[0]) throw Errors.notFound("Notification");
    return { id, read: true };
  }

  async markAllRead(userId: string) {
    const r = await this.db.query(`update notifications set read_at = now() where user_id = $1 and read_at is null returning id`, [userId]);
    return { updated: r.rows.length };
  }

  /** Worker job: deliver queued SMS. Failures retry up to 5 times. */
  async sendQueuedSms(limit = 50) {
    const rows = (await this.db.query(`select * from sms_outbox where status = 'queued' and attempts < 5 order by created_at limit $1`, [limit])).rows;
    let sent = 0;
    let failed = 0;
    for (const m of rows) {
      try {
        await this.sms.sendText(m.to_mobile, m.text, m.id);
        await this.db.query(`update sms_outbox set status='sent', sent_at=now(), attempts=attempts+1 where id=$1`, [m.id]);
        sent++;
      } catch (e: any) {
        const msg = String(e?.message ?? e).slice(0, 300);
        await this.db.query(
          `update sms_outbox set attempts=attempts+1, last_error=$2, status = case when attempts + 1 >= 5 then 'failed' else 'queued' end where id=$1`,
          [m.id, msg],
        );
        failed++;
        this.log.warn(`sms ${m.id} failed: ${msg}`);
      }
    }
    return { sent, failed };
  }
}
