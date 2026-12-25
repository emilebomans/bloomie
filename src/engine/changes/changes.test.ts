import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDiff, emptySnapshot, isEmpty, summarize, touchedIds, undoOps, type PlanOp, type PlanTable, type Row, type Snapshot } from "./changes.ts";

/** A tiny in-memory plan store that runs ops the way src/lib/data/plan-changes.ts does. */
class Store {
  next = 100;
  t: Record<PlanTable, Map<number, Row>> = { plan_sessions: new Map(), plans: new Map() };
  constructor(s: Partial<Snapshot>) {
    for (const k of ["plan_sessions", "plans"] as PlanTable[]) for (const r of s[k] ?? []) this.t[k].set(r.id, { ...r });
  }
  snap(ids: Record<PlanTable, number[]>): Snapshot {
    const s = emptySnapshot();
    for (const k of ["plan_sessions", "plans"] as PlanTable[]) s[k] = ids[k].filter((id) => this.t[k].has(id)).map((id) => ({ ...(this.t[k].get(id) as Row) }));
    return s;
  }
  /** Returns before and after snapshots, like applyPlanChange. */
  apply(ops: PlanOp[]): { before: Snapshot; after: Snapshot } {
    const touched = touchedIds(ops);
    const before = this.snap(touched);
    const added: Record<PlanTable, number[]> = { plan_sessions: [], plans: [] };
    for (const o of ops) {
      if (o.op === "delete") for (const id of o.ids) this.t[o.table].delete(id);
      if (o.op === "update") {
        const r = this.t[o.table].get(o.id);
        if (r) this.t[o.table].set(o.id, { ...r, ...o.patch, updated_at: "now" });
      }
      if (o.op === "insert") for (const r of o.rows) { const id = this.next++; this.t[o.table].set(id, { ...r, id } as Row); added[o.table].push(id); }
    }
    const after = this.snap({ plan_sessions: [...touched.plan_sessions, ...added.plan_sessions], plans: [...touched.plans, ...added.plans] });
    return { before, after };
  }
  rows(k: PlanTable) {
    return [...this.t[k].values()].map(({ id: _id, updated_at: _u, adjusted_on: _a, ...rest }) => rest).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
}

const S = (id: number, date: string, title: string, extra: Record<string, unknown> = {}): Row => ({ id, plan_id: 1, date, title, session_type: "easy", status: "planned", adjusted_on: null, ...extra });
const PLAN = (id: number, status: string): Row => ({ id, name: `Plan ${id}`, status, start_date: "2026-12-14" });

function roundTrip(store: Store, ops: PlanOp[]) {
  const start = { sessions: store.rows("plan_sessions"), plans: store.rows("plans") };
  const { before, after } = store.apply(ops);
  const d = computeDiff(before, after);
  assert.ok(!isEmpty(d), "the change should show in the diff");
  store.apply(undoOps(before, after));
  assert.deepEqual(store.rows("plan_sessions"), start.sessions);
  assert.deepEqual(store.rows("plans"), start.plans);
  return d;
}

test("skip, and undo puts it back", () => {
  const st = new Store({ plan_sessions: [S(1, "2026-12-14", "Easy 40 min")] });
  const d = roundTrip(st, [{ op: "update", table: "plan_sessions", id: 1, patch: { status: "skipped" } }]);
  assert.equal(summarize(d), "Skipped Easy 40 min on Mon 14 Dec");
});

test("move, remove and add each undo cleanly", () => {
  const st = new Store({ plan_sessions: [S(1, "2026-12-14", "Easy 40 min"), S(2, "2026-12-15", "5 × 6 min")] });
  assert.equal(summarize(roundTrip(st, [{ op: "update", table: "plan_sessions", id: 2, patch: { date: "2026-12-17" } }])), "Moved 5 × 6 min from Tue 15 Dec to Thu 17 Dec");
  assert.equal(summarize(roundTrip(st, [{ op: "delete", table: "plan_sessions", ids: [1] }])), "Removed Easy 40 min on Mon 14 Dec");
  assert.equal(summarize(roundTrip(st, [{ op: "insert", table: "plan_sessions", rows: [{ plan_id: null, date: "2026-12-16", title: "Core 20", session_type: "core", status: "planned" }] }])), "Added Core 20 on Wed 16 Dec");
});

test("a regenerated plan (archive, clear, insert many) undoes back to the old plan", () => {
  const old = Array.from({ length: 30 }, (_, i) => S(i + 1, `2026-12-${String(10 + (i % 18)).padStart(2, "0")}`, `Old ${i}`));
  const st = new Store({ plans: [PLAN(1, "active"), PLAN(2, "archived")], plan_sessions: old });
  const fresh = Array.from({ length: 120 }, (_, i) => ({ plan_id: 2, date: "2026-12-20", title: `New ${i}`, session_type: "easy", status: "planned" }));
  const d = roundTrip(st, [
    { op: "update", table: "plans", id: 1, patch: { status: "archived" } },
    { op: "delete", table: "plan_sessions", ids: old.filter((s) => String(s.date) >= "2026-12-14").map((s) => s.id) },
    { op: "insert", table: "plan_sessions", rows: fresh },
    { op: "update", table: "plans", id: 2, patch: { status: "active" } },
  ]);
  assert.equal(d.added.length, 120);
  assert.match(summarize(d), /Added 120 sessions; Removed \d+ sessions; Archived Plan 1; Made Plan 2 the active plan/);
});

test("a morning-rule swap undoes, but keeps today's adjusted_on so the rules don't redo it", () => {
  const st = new Store({ plan_sessions: [S(1, "2026-12-14", "5 × 6 min", { session_type: "threshold" })] });
  const { before, after } = st.apply([{ op: "update", table: "plan_sessions", id: 1, patch: { title: "Easy 40 min", session_type: "easy", adjusted_on: "2026-12-14", rule: "strong" } }]);
  assert.equal(summarize(computeDiff(before, after)), "Changed 5 × 6 min to Easy 40 min on Mon 14 Dec");
  const ops = undoOps(before, after);
  assert.equal(ops.length, 1);
  assert.ok(ops[0].op === "update" && !("adjusted_on" in ops[0].patch));
  st.apply(ops);
  const r = st.t.plan_sessions.get(1) as Row;
  assert.equal(r.title, "5 × 6 min");
  assert.equal(r.adjusted_on, "2026-12-14");
});

test("only bookkeeping changed: no version", () => {
  const st = new Store({ plan_sessions: [S(1, "2026-12-14", "Easy")] });
  const { before, after } = st.apply([{ op: "update", table: "plan_sessions", id: 1, patch: { adjusted_on: "2026-12-14" } }]);
  assert.ok(isEmpty(computeDiff(before, after)));
});

test("undo of an undo is the original change again", () => {
  const st = new Store({ plan_sessions: [S(1, "2026-12-14", "Easy")] });
  const first = st.apply([{ op: "update", table: "plan_sessions", id: 1, patch: { status: "skipped" } }]);
  const second = st.apply(undoOps(first.before, first.after));
  st.apply(undoOps(second.before, second.after));
  assert.equal((st.t.plan_sessions.get(1) as Row).status, "skipped");
});

test("rows deleted since the change are left alone", () => {
  const st = new Store({});
  const { before, after } = st.apply([{ op: "insert", table: "plan_sessions", rows: [{ date: "2026-12-14", title: "A" }] }]);
  const id = after.plan_sessions[0].id;
  st.t.plan_sessions.delete(id);
  assert.deepEqual(undoOps(before, after, { plan_sessions: new Set(), plans: new Set() }), []);
});
