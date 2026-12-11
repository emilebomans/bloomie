import { test } from "node:test";
import assert from "node:assert/strict";
import { retryDelayMs, tokenExpiry } from "./client.ts";

test("retry delay backs off and honours Retry-After", () => {
  assert.equal(retryDelayMs(1, null), 2000);
  assert.equal(retryDelayMs(3, null), 8000);
  assert.equal(retryDelayMs(9, null), 30000);
  assert.equal(retryDelayMs(1, "5"), 5000);
  assert.equal(retryDelayMs(1, "600"), 60000);
});

test("token expiry is read from the JWT, with a 12-hour fallback", () => {
  const exp = 2_000_000_000;
  const jwt = `x.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.y`;
  assert.equal(tokenExpiry(jwt), exp * 1000);
  assert.equal(tokenExpiry("not-a-jwt", 1000), 1000 + 12 * 3_600_000);
});
