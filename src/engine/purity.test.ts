// Engines are pure: no database, no network, no framework. See docs/sprint-8-spec.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE = dirname(fileURLToPath(import.meta.url));
const ALLOWED_PACKAGES = ["@garmin/fitsdk"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

test("engine code imports only engine code, node built-ins and allowed packages", () => {
  const problems: string[] = [];
  for (const file of walk(ENGINE)) {
    if (file.endsWith(".test.ts")) continue;
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?[^;]*?from\s*"([^"]+)"/gms)) {
      const typeOnly = Boolean(m[2]);
      const spec = m[3];
      const where = relative(ENGINE, file);
      if (spec.startsWith("node:") || ALLOWED_PACKAGES.includes(spec)) continue;
      if (spec.startsWith("@/")) {
        if (!spec.startsWith("@/engine/") && !typeOnly) problems.push(`${where}: ${spec}`);
        continue;
      }
      if (spec.startsWith(".")) {
        const target = resolve(dirname(file), spec);
        if (!target.startsWith(ENGINE) && !typeOnly) problems.push(`${where}: ${spec}`);
        continue;
      }
      problems.push(`${where}: package ${spec}`);
    }
    if (/\bfetch\s*\(/.test(src)) problems.push(`${relative(ENGINE, file)}: calls fetch`);
    if (/process\.env/.test(src)) problems.push(`${relative(ENGINE, file)}: reads process.env`);
  }
  assert.deepEqual(problems, []);
});
