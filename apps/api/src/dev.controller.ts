/**
 * Local development only: stands in for MinIO when STORAGE_PROVIDER=memory, so the apps can upload and open files.
 * Registered only when APP_ENV=development and the storage is in memory (see app.module.ts); never in staging/prod.
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Public } from "./common/guards.js";
import { MemoryStorage, STORAGE } from "./integrations/providers.js";
import { COBANK, MockCobank } from "./integrations/cobank.js";
import { DB, type Db } from "./db/db.js";

@Controller("dev/storage")
export class DevStorageController {
  constructor(@Inject(STORAGE) private readonly storage: MemoryStorage) {}

  @Public()
  @Put(":key")
  async upload(@Param("key") key: string, @Req() req: Request, @Res() res: Response) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    this.storage.putBytes(Buffer.from(key, "base64url").toString(), Buffer.concat(chunks), String(req.headers["content-type"] ?? "application/octet-stream"));
    res.status(200).end();
  }

  @Public()
  @Get(":key")
  download(@Param("key") key: string, @Req() req: Request, @Res() res: Response) {
    const o = this.storage.bytes.get(Buffer.from(key, "base64url").toString());
    if (!o) return res.status(404).end();
    res.setHeader("content-type", o.mime);
    // behaves like the signed S3 link: inline for "view", attachment for "download"
    const d = req.query.d === "inline" ? "inline" : "attachment";
    res.setHeader("content-disposition", `${d}; filename*=UTF-8''${encodeURIComponent(String(req.query.f ?? "file"))}`);
    res.send(o.data);
  }
}

/**
 * Development only (registered only when APP_ENV=development and the bank is the mock): simulates an incoming bank
 * transfer, so the deposit screens can be tried locally, and the bank's answer to an outgoing transfer (withdrawal or
 * disbursement). The next poll (worker or admin) picks either up.
 */
@Controller("dev/cobank")
export class DevCobankController {
  constructor(@Inject(COBANK) private readonly cobank: MockCobank, @Inject(DB) private readonly db: Db) {}

  /** Moves a facility's instalments, or a debt purchase's cheques, so that the first falls due `days` ago (doc 10 C15). */
  @Post("shift-due")
  @Public()
  @HttpCode(200)
  async shift(@Body() body: any) {
    const p = [String(body?.request_id), Number(body?.days ?? 0)];
    await this.db.query(`update facility_loans l set rows = (select jsonb_agg(jsonb_build_object('due', to_char((r->>'due')::date + (current_date - $2::int - (l.rows->0->>'due')::date), 'YYYY-MM-DD'), 'amount', r->>'amount')) from jsonb_array_elements(l.rows) r) where request_id = $1 and jsonb_array_length(rows) > 0`, p);
    await this.db.query(`update debt_cheques set due_on = current_date - $2::int where request_id = $1`, p);
    return { ok: true };
  }

  @Post("deposit")
  @Public()
  @HttpCode(201)
  deposit(@Body() body: any) {
    const ref = this.cobank.deposit({
      payId: body?.pay_id ?? null, amount: BigInt(String(body?.amount ?? "0")), sourceIban: body?.source_iban ? String(body.source_iban) : null,
      sourceName: body?.source_name ?? "واریزکننده", ...(body?.kyt ? { kyt: body.kyt } : {}), ...(body?.account_iban ? { accountIban: String(body.account_iban) } : {}),
    });
    return { reference: ref };
  }

  /** What the bank says is in an account of the fund. */
  @Post("balance")
  @Public()
  @HttpCode(200)
  balance(@Body() body: any) { this.cobank.balances.set(String(body?.iban), BigInt(String(body?.amount ?? "0"))); return { ok: true }; }

  /** Moves every outgoing transfer still in the bank's queue to `state` (default TRANSFERRED = paid). */
  @Post("settle")
  @Public()
  @HttpCode(200)
  settle(@Body() body: any) {
    const state = String(body?.state ?? "TRANSFERRED") as any;
    const done: string[] = [];
    for (const [id, s] of this.cobank.settlements) if (s.state === "RECEIVED" || s.state.endsWith("_PROCESSING")) { this.cobank.setSettlement(id, state); done.push(id); }
    return { settled: done.length };
  }
}
