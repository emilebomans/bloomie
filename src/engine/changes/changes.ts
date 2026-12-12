// Plan changes as data: what changed between two snapshots of the plan, a
// one-line summary for people, and the operations that undo it. Pure: the
// database side is src/lib/data/plan-changes.ts.

export type PlanTable = "plan_sessions" | "plans";
export const PLAN_TABLES: PlanTable[] = ["plan_sessions", "plans"];
export type Row = Record<string, unknown> & { id: number };
export type Snapshot = Record<PlanTable, Row[]>;
export type ChangeSource = "you" | "rule" | "coach" | "sync";

export type PlanOp =
  | { op: "insert"; table: PlanTable; rows: Record<string, unknown>[] }
  | { op: "update"; table: PlanTable; id: number; patch: Record<string, unknown> }
  | { op: "delete"; table: PlanTable; ids: number[] };

export type RowRef = { table: PlanTable; id: number; label: string; date: string | null };
export type FieldChange = RowRef & { fields: Record<string, [unknown, unknown]> };
export type Diff = { added: RowRef[]; removed: RowRef[]; changed: FieldChange[] };

/** Bookkeeping fields: they change on every write and never make a change on their own. */
const BOOKKEEPING = new Set(["updated_at", "adjusted_on", "created_at"]);
/** Never written back by an undo. adjusted_on stays as it is, so the morning rules don't redo an undone change the same day. */
const NOT_RESTORED = new Set(["id", "user_id", "created_at", "updated_at", "adjusted_on"]);

export const emptySnapshot = (): Snapshot => ({ plan_sessions: [], plans: [] });

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return JSON.stringify(a) === JSON.stringify(b);
}

function ref(table: PlanTable, r: Row): RowRef {
  const label = table === "plans" ? String(r.name ?? `plan ${r.id}`) : String(r.title ?? r.session_type ?? `session ${r.id}`);
  const date = typeof r.date === "string" ? r.date : typeof r.start_date === "string" ? r.start_date : null;
  return { table, id: Number(r.id), label, date };
}

export function computeDiff(before: Snapshot, after: Snapshot): Diff {
  const d: Diff = { added: [], removed: [], changed: [] };
  for (const t of PLAN_TABLES) {
    const b = new Map(before[t].map((r) => [Number(r.id), r]));
    const a = new Map(after[t].map((r) => [Number(r.id), r]));
    for (const [id, r] of a) if (!b.has(id)) d.added.push(ref(t, r));
    for (const [id, r] of b) if (!a.has(id)) d.removed.push(ref(t, r));
    for (const [id, rb] of b) {
      const ra = a.get(id);
      if (!ra) continue;
      const fields: Record<string, [unknown, unknown]> = {};
      for (const k of new Set([...Object.keys(rb), ...Object.keys(ra)])) {
        if (BOOKKEEPING.has(k)) continue;
        if (!same(rb[k], ra[k])) fields[k] = [rb[k] ?? null, ra[k] ?? null];
      }
      if (Object.keys(fields).length) d.changed.push({ ...ref(t, ra), fields });
    }
  }
  return d;
}

export const isEmpty = (d: Diff) => !d.added.length && !d.removed.length && !d.changed.length;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function shortDay(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

function describeChange(c: FieldChange): string {
  const on = c.date ? ` on ${shortDay(c.date)}` : "";
  if (c.table === "plans") {
    if (c.fields.status) return c.fields.status[1] === "archived" ? `Archived ${c.label}` : `Made ${c.label} the active plan`;
    return `Changed ${c.label}`;
  }
  const f = c.fields;
  if (f.status && f.status[1] === "skipped") return `Skipped ${c.label}${on}`;
  if (f.status && f.status[0] === "skipped" && f.status[1] === "planned" && !f.date) return `Unskipped ${c.label}${on}`;
  if (f.date) return `Moved ${c.label} from ${shortDay(String(f.date[0]))} to ${shortDay(String(f.date[1]))}`;
  if (f.title) return `Changed ${String(f.title[0] ?? "a session")} to ${String(f.title[1] ?? "another session")}${on}`;
  if (f.status) return `Marked ${c.label} ${String(f.status[1])}${on}`;
  return `Changed ${c.label}${on}`;
}

function countPhrase(verb: string, refs: RowRef[]): string {
  const sessions = refs.filter((r) => r.table === "plan_sessions");
  const plans = refs.filter((r) => r.table === "plans");
  const parts: string[] = [];
  if (plans.length) parts.push(plans.length === 1 ? `${verb} plan ${plans[0].label}` : `${verb} ${plans.length} plans`);
  if (sessions.length === 1) parts.push(`${verb} ${sessions[0].label}${sessions[0].date ? ` on ${shortDay(sessions[0].date)}` : ""}`);
  else if (sessions.length) parts.push(`${verb} ${sessions.length} sessions`);
  return parts.join("; ");
}

/** One line for people: "Skipped Easy 40 min on Mon 14 Dec". */
export function summarize(d: Diff): string {
  const parts: string[] = [];
  if (d.added.length) parts.push(countPhrase("Added", d.added));
  if (d.removed.length) parts.push(countPhrase("Removed", d.removed));
  if (d.changed.length <= 2) parts.push(...d.changed.map(describeChange));
  else parts.push(`Changed ${d.changed.length} ${d.changed.every((c) => c.table === "plan_sessions") ? "sessions" : "items"}`);
  const s = parts.filter(Boolean).join("; ");
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "No change";
}

/**
 * The operations that turn `after` back into `before`. Rows added by the
 * change are deleted, removed rows are added again (with new ids), and
 * changed rows get their old values back. `current` lists the ids that still
 * exist, so a row deleted since isn't touched.
 */
export function undoOps(before: Snapshot, after: Snapshot, current?: Record<PlanTable, Set<number>>): PlanOp[] {
  const ops: PlanOp[] = [];
  const exists = (t: PlanTable, id: number) => !current || current[t].has(id);
  // Plans first when re-adding (sessions point at them), sessions first when deleting.
  for (const t of ["plans", "plan_sessions"] as PlanTable[]) {
    const b = new Map(before[t].map((r) => [Number(r.id), r]));
    for (const ra of after[t]) {
      const rb = b.get(Number(ra.id));
      if (!rb || !exists(t, Number(ra.id))) continue;
      const patch: Record<string, unknown> = {};
      for (const k of Object.keys(rb)) if (!NOT_RESTORED.has(k) && !same(rb[k], ra[k])) patch[k] = rb[k] ?? null;
      if (Object.keys(patch).length) ops.push({ op: "update", table: t, id: Number(ra.id), patch });
    }
  }
  for (const t of ["plans", "plan_sessions"] as PlanTable[]) {
    const a = new Set(after[t].map((r) => Number(r.id)));
    const back = before[t].filter((r) => !a.has(Number(r.id))).map((r) => {
      const row: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) if (k !== "id" && k !== "created_at" && k !== "updated_at") row[k] = v;
      return row;
    });
    if (back.length) ops.push({ op: "insert", table: t, rows: back });
  }
  for (const t of ["plan_sessions", "plans"] as PlanTable[]) {
    const b = new Set(before[t].map((r) => Number(r.id)));
    const ids = after[t].map((r) => Number(r.id)).filter((id) => !b.has(id) && exists(t, id));
    if (ids.length) ops.push({ op: "delete", table: t, ids });
  }
  return ops;
}

/** Ids each operation touches, by table, before it runs. */
export function touchedIds(ops: PlanOp[]): Record<PlanTable, number[]> {
  const out: Record<PlanTable, Set<number>> = { plan_sessions: new Set(), plans: new Set() };
  for (const o of ops) {
    if (o.op === "update") out[o.table].add(o.id);
    if (o.op === "delete") for (const id of o.ids) out[o.table].add(id);
  }
  return { plan_sessions: [...out.plan_sessions], plans: [...out.plans] };
}

/** Does this version touch that session? For the undo bar on a session page. */
export function touchesSession(d: Diff, sessionId: number): boolean {
  return [...d.added, ...d.removed, ...d.changed].some((r) => r.table === "plan_sessions" && r.id === sessionId);
}
