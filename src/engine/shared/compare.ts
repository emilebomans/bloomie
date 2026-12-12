// Compare stored rows with freshly computed ones, field by field. Used by
// `npm run rebuild` and the replay tests.

export type Mismatch = { key: string; field: string; stored: unknown; fresh: unknown };
export type Comparison = { compared: number; missing: string[]; extra: string[]; mismatches: Mismatch[] };

function close(a: unknown, b: unknown, tol: number): boolean {
  if ((a ?? null) === null || (b ?? null) === null) return (a ?? null) === (b ?? null);
  const na = Number(a);
  const nb = Number(b);
  if (typeof a !== "object" && typeof b !== "object" && Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== "" && String(b).trim() !== "") {
    return Math.abs(na - nb) <= tol * Math.max(1, Math.abs(na), Math.abs(nb));
  }
  if (typeof a === "object" && typeof b === "object") {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], tol));
  }
  return String(a) === String(b);
}

/**
 * `missing`: keys stored but not computed; `extra`: computed but not stored.
 * Numbers match within `tol`, relative to their size (at least 1), so 0.001
 * allows 0.001 on small values and 0.1% on large ones.
 */
export function compareRows<R extends Record<string, unknown>>(stored: R[], fresh: R[], keyOf: (r: R) => string, fields: string[], tol = 0.001): Comparison {
  const s = new Map(stored.map((r) => [keyOf(r), r]));
  const f = new Map(fresh.map((r) => [keyOf(r), r]));
  const out: Comparison = { compared: 0, missing: [], extra: [], mismatches: [] };
  for (const [k, rs] of s) {
    const rf = f.get(k);
    if (!rf) {
      out.missing.push(k);
      continue;
    }
    out.compared++;
    for (const field of fields) if (!close(rs[field], rf[field], tol)) out.mismatches.push({ key: k, field, stored: rs[field] ?? null, fresh: rf[field] ?? null });
  }
  for (const k of f.keys()) if (!s.has(k)) out.extra.push(k);
  return out;
}

export const identical = (c: Comparison) => !c.missing.length && !c.extra.length && !c.mismatches.length;

export function describe(name: string, c: Comparison, show = 5): string {
  const head = `${name}: ${c.compared} compared, ${c.mismatches.length} differences, ${c.missing.length} only stored, ${c.extra.length} only computed`;
  const lines = c.mismatches.slice(0, show).map((m) => `    ${m.key} ${m.field}: stored ${JSON.stringify(m.stored)}, computed ${JSON.stringify(m.fresh)}`);
  if (c.missing.length) lines.push(`    only stored: ${c.missing.slice(0, show).join(", ")}${c.missing.length > show ? ", …" : ""}`);
  if (c.extra.length) lines.push(`    only computed: ${c.extra.slice(0, show).join(", ")}${c.extra.length > show ? ", …" : ""}`);
  return [head, ...lines].join("\n");
}
