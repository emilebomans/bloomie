// Settings → System → Export all my data: every table (your rows only, by
// row-level security) zipped, stored in the private `exports` bucket, and
// handed back as a signed link that expires after an hour.
import type { SupabaseClient } from "@supabase/supabase-js";
import { strToU8, zipSync } from "fflate";
import { EXPORT_TABLES, exportFiles } from "../engine/shared/export.ts";
import { selectAll } from "./data/load.ts";

export async function buildExport(db: SupabaseClient, userId: string, now = new Date()): Promise<{ path: string; bytes: number; rows: number }> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  const missing: string[] = [];
  for (const t of EXPORT_TABLES) {
    try {
      tables[t] = (await selectAll(db, t, "*", (q) => q)) as Record<string, unknown>[];
    } catch {
      missing.push(t);
    }
  }
  const fitFiles = (tables.activities ?? []).filter((a) => a.fit_path).length;
  const files = exportFiles({ exportedAt: now.toISOString(), tables, missing, fitFiles });
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
  const path = `${userId}/bloomie-export-${now.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.zip`;
  const { error } = await db.storage.from("exports").upload(path, zip, { contentType: "application/zip", upsert: true });
  if (error) throw new Error(`Could not store the export: ${error.message}`);
  // Keep only the newest three.
  const { data: list } = await db.storage.from("exports").list(userId, { sortBy: { column: "name", order: "desc" } });
  const old = (list ?? []).slice(3).map((f) => `${userId}/${f.name}`);
  if (old.length) await db.storage.from("exports").remove(old);
  return { path, bytes: zip.byteLength, rows: Object.values(tables).reduce((a, r) => a + r.length, 0) };
}
