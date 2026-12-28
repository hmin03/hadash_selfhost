import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Admin authentication.
 *
 * The admin password comes from ADMIN_PASSWORD, or is set on first visit to
 * /admin and stored as a scrypt hash in data/auth.json. Sessions are signed
 * cookies (expiry + HMAC), so they survive container restarts.
 */

export const SESSION_COOKIE = "hadash_admin";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_PASSWORD_LENGTH = 8;
/** Failure entries idle longer than this are dropped. */
const FAILURE_TTL_MS = 10 * 60_000;
/** Most addresses remembered at once. The one idle longest goes first. */
export const MAX_FAILURE_KEYS = 1000;

interface AuthFile {
  sessionSecret: string;
  passwordHash?: string; // "salt:hash" hex
}

function hashPassword(password: string, salt = randomBytes(16)): string {
  const hash = scryptSync(password, salt, 32);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyHash(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

function safeEqualStrings(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export class AdminAuth {
  private failures = new Map<string, { count: number; until: number; last: number }>();

  private constructor(
    private readonly file: string,
    private data: AuthFile,
    private readonly envPassword: string | undefined,
  ) {}

  static async open(dataDir: string, envPassword?: string): Promise<AdminAuth> {
    await mkdir(dataDir, { recursive: true });
    const file = path.join(dataDir, "auth.json");
    let data: AuthFile | undefined;
    try {
      data = JSON.parse(await readFile(file, "utf8")) as AuthFile;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    if (!data?.sessionSecret) {
      data = { ...data, sessionSecret: randomBytes(32).toString("hex") };
      await writeFile(file, JSON.stringify(data, null, 2), { mode: 0o600 });
    }
    return new AdminAuth(file, data, envPassword || undefined);
  }

  /** True until a password exists (env or stored). */
  needsSetup(): boolean {
    return !this.envPassword && !this.data.passwordHash;
  }

  passwordFromEnv(): boolean {
    return Boolean(this.envPassword);
  }

  async setPassword(password: string): Promise<void> {
    if (this.envPassword) throw new Error("Password is set by ADMIN_PASSWORD");
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    this.data = { ...this.data, passwordHash: hashPassword(password) };
    await writeFile(this.file, JSON.stringify(this.data, null, 2), { mode: 0o600 });
  }

  /** Check a login attempt. Locks out an address for a while after repeated failures. */
  checkPassword(password: string, clientKey: string, now = Date.now()): "ok" | "bad" | "locked" {
    // The map is kept in order of last failure, so stale entries are in front.
    for (const [key, f] of this.failures) {
      if (now - f.last <= FAILURE_TTL_MS) break;
      this.failures.delete(key);
    }
    const f = this.failures.get(clientKey);
    if (f && f.until > now) return "locked";

    const ok = this.envPassword
      ? safeEqualStrings(password, this.envPassword)
      : this.data.passwordHash
        ? verifyHash(password, this.data.passwordHash)
        : false;

    if (ok) {
      this.failures.delete(clientKey);
      return "ok";
    }
    const count = (f?.count ?? 0) + 1;
    this.failures.delete(clientKey); // re-added at the end, as the latest failure
    this.failures.set(clientKey, { count, until: count >= 5 ? now + 60_000 : 0, last: now });
    if (this.failures.size > MAX_FAILURE_KEYS) this.failures.delete(this.failures.keys().next().value!);
    return "bad";
  }

  createSession(now = Date.now()): string {
    const exp = String(now + SESSION_TTL_MS);
    return `${exp}.${this.sign(exp)}`;
  }

  verifySession(token: string | undefined, now = Date.now()): boolean {
    if (!token) return false;
    const [exp, sig] = token.split(".");
    if (!exp || !sig || !/^\d+$/.test(exp)) return false;
    if (Number(exp) < now) return false;
    return safeEqualStrings(sig, this.sign(exp));
  }

  sessionMaxAgeSec(): number {
    return SESSION_TTL_MS / 1000;
  }

  private sign(value: string): string {
    return createHmac("sha256", this.data.sessionSecret).update(value).digest("hex");
  }
}

/** Read one cookie from a Cookie header without pulling in a parser. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}
