import { test } from "node:test";
import assert from "node:assert/strict";
import { askJson } from "./ask.ts";

test("an unusable answer goes to the next model; without a budget Claude isn't called", async () => {
  const real = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (u: string) => {
    urls.push(u);
    return new Response(JSON.stringify({ choices: [{ message: { content: u.includes("one") ? "sorry" : 'Here: {"brief":"Rest."}' } }] }));
  }) as never;
  try {
    const p = (key: "claude" | "gemini" | "groq", url: string) => ({ key, label: key, url, model: "m", apiKey: "k" });
    const r = await askJson({ system: "s", user: "u", list: [p("claude", "x"), p("gemini", "https://one.test"), p("groq", "https://two.test")], read: (j) => (typeof j.brief === "string" ? j.brief : null) });
    assert.deepEqual(r, { ok: true, value: "Rest.", model: "m", label: "groq" });
    assert.deepEqual(urls, ["https://one.test", "https://two.test"]);
  } finally {
    globalThis.fetch = real;
  }
});
