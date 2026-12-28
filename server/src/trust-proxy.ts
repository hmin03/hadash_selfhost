import { isIP } from "node:net";

/**
 * Parse TRUST_PROXY: the reverse proxy's IP address or CIDR range, or several
 * separated by commas. X-Forwarded-For is believed only on requests from
 * these addresses. Blank means no proxy.
 *
 * There is no "trust everyone" value: with one, any client could pick its own
 * address and dodge the login lockout.
 */
export function parseTrustProxy(value: string | undefined): string[] {
  const entries = (value ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  if (entries.length === 1 && entries[0]!.toLowerCase() === "false") return [];
  for (const entry of entries) {
    const [address = "", prefix, ...rest] = entry.split("/");
    const version = isIP(address);
    const bits = prefix === undefined ? 1 : /^\d{1,3}$/.test(prefix) ? Number(prefix) : 0;
    // A /0 range would trust everyone.
    if (!version || rest.length > 0 || bits < 1 || bits > (version === 4 ? 32 : 128)) {
      throw new Error(`TRUST_PROXY must be your reverse proxy's IP address or range, such as 172.18.0.5 or 172.18.0.0/16, not "${entry}"`);
    }
  }
  return entries;
}
