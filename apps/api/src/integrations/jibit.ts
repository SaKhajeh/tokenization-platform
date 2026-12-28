/**
 * Jibit HTTP client with per-product token caching (see plan/04-integrations-jibit.md).
 * Every product has its own token endpoint and field names; tokens are refreshed shortly before expiry.
 * All calls must leave from the static, allow-listed egress IP (infra concern, not code).
 */
export interface JibitProduct {
  name: "ide" | "pulse" | "cobank";
  tokenPath: string;
  tokenBody: () => Record<string, unknown>;
  readToken: (json: any) => string;
}

/**
 * A refused or failed call. `code` is Jibit's own error code. Messages never hold the query string: it carries national
 * codes, mobiles and IBANs, and messages reach the logs.
 */
export class JibitError extends Error {
  constructor(readonly status: number, readonly code: string | null, message: string, readonly body: unknown = null) { super(message); }
}
/** Each product has its own shape: {code}, {errors: [{code}]} or {errorCode}. */
const errorCode = (b: any): string | null => { const c = b?.code ?? b?.errors?.[0]?.code ?? b?.errorCode; return c === undefined || c === null || c === "" ? null : String(c); };

export class JibitHttp {
  private tokens = new Map<string, { token: string; exp: number }>();

  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  private async token(p: JibitProduct): Promise<string> {
    const cached = this.tokens.get(p.name);
    if (cached && cached.exp > Date.now() + 60_000) return cached.token;
    const res = await this.raw("POST", p.tokenPath, p.tokenBody());
    const token = p.readToken(res);
    if (!token) throw new Error(`Jibit ${p.name}: no token in response`);
    this.tokens.set(p.name, { token, exp: jwtExpMs(token) ?? Date.now() + 10 * 60_000 });
    return token;
  }

  async call<T>(p: JibitProduct, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const token = await this.token(p);
    try {
      return await this.raw(method, path, body, token);
    } catch (e: any) {
      if (e?.status === 401) {
        this.tokens.delete(p.name); // token revoked early: retry once with a fresh one
        return this.raw(method, path, body, await this.token(p));
      }
      throw e;
    }
  }

  private async raw(method: string, path: string, body?: unknown, token?: string): Promise<any> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(this.baseUrl + path, {
        method,
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
      const text = await res.text(), where = `Jibit ${method} ${path.split("?")[0]}`;
      let json: any = {};
      try { json = text ? JSON.parse(text) : {}; } catch { if (res.ok) throw new JibitError(502, null, `${where} → ${res.status}: not JSON`); }
      if (!res.ok) { const code = errorCode(json); throw new JibitError(res.status, code, `${where} → ${res.status}${code ? ` ${code}` : ""}`, json); }
      return json;
    } catch (e: any) {
      if (e instanceof JibitError) throw e;
      // no answer: a timeout or a broken connection (the call may still have reached Jibit)
      throw new JibitError(504, null, `Jibit ${method} ${path.split("?")[0]} → ${e?.name === "AbortError" ? "timeout" : e?.cause?.code ?? e?.name ?? "network error"}`);
    } finally {
      clearTimeout(t);
    }
  }
}

function jwtExpMs(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Cobank token scopes we need (plan/04 §5). */
export const COBANK_SCOPES = ["ACCOUNTS", "AUG_STATEMENT", "AUG_STATEMENT_VARIZ", "VARIZ_PID", "SETTLEMENT", "AUGMENTED_TRANSFER", "BALANCE", "REPORT"];

export const jibitProducts = (cfg: {
  ideApiKey: string; ideSecret: string; smsApiKey: string; smsSecret: string; cobankApiKey?: string; cobankSecret?: string;
}) => ({
  ide: {
    name: "ide",
    tokenPath: "/ide/v1/tokens/generate",
    tokenBody: () => ({ apiKey: cfg.ideApiKey, secretKey: cfg.ideSecret }),
    readToken: (j: any) => j.accessToken,
  } satisfies JibitProduct,
  pulse: {
    name: "pulse",
    tokenPath: "/pulse/api/v1/auth/authenticate",
    tokenBody: () => ({ api_key: cfg.smsApiKey, secret_key: cfg.smsSecret }),
    readToken: (j: any) => j.access_token,
  } satisfies JibitProduct,
  cobank: {
    name: "cobank",
    tokenPath: "/cobank/v1/tokens/generate",
    tokenBody: () => ({ apiKey: cfg.cobankApiKey ?? "", secretKey: cfg.cobankSecret ?? "", scopes: COBANK_SCOPES }) as any,
    readToken: (j: any) => j.accessToken,
  } satisfies JibitProduct,
});
