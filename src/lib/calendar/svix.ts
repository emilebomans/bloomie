// Resend signs webhooks the Svix way.
import { createHmac, timingSafeEqual } from "node:crypto";

/** Svix signature check: HMAC-SHA256 of "id.timestamp.body" with the base64 secret after "whsec_". */
export function verifySvix(body: string, h: { id: string | null; ts: string | null; sig: string | null }, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!h.id || !h.ts || !h.sig) return false;
  const ts = Number(h.ts);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${h.id}.${h.ts}.${body}`).digest();
  return h.sig.split(" ").some((part) => {
    const [, v] = part.split(",");
    if (!v) return false;
    const got = Buffer.from(v, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
