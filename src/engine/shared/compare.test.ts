import { test } from "node:test";
import assert from "node:assert/strict";
import { compareRows, identical } from "./compare.ts";

test("numbers match within tolerance; strings from the database count as numbers", () => {
  const c = compareRows([{ d: "a", ctl: "20.1", m: "pace" }], [{ d: "a", ctl: 20.1, m: "pace" }], (r) => String(r.d), ["ctl", "m"]);
  assert.ok(identical(c));
  const d = compareRows([{ d: "a", ctl: 20.1 }], [{ d: "a", ctl: 20.3 }], (r) => String(r.d), ["ctl"]);
  assert.equal(d.mismatches.length, 1);
});

test("missing and extra rows, nulls and nested JSON", () => {
  type R = Record<string, unknown>;
  const c = compareRows<R>(
    [{ k: 1, best: { "300": { d: 1000.0004 } }, v: null }, { k: 2, best: {}, v: null }],
    [{ k: 1, best: { "300": { d: 1000 } }, v: null }, { k: 3, best: {}, v: 1 }],
    (r) => String(r.k),
    ["best", "v"],
  );
  assert.deepEqual(c.missing, ["2"]);
  assert.deepEqual(c.extra, ["3"]);
  assert.equal(c.mismatches.length, 0);
});
