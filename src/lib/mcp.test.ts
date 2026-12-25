import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRpc, hashToken, newToken, tokenMatches, type McpTool } from "./mcp.ts";

const tools: McpTool[] = [{ name: "get_plan", description: "Plan", inputSchema: { type: "object", properties: {} }, run: async (a) => ({ sessions: [{ title: "Long run 40 min" }], args: a }) }];

test("MCP: initialize, list, call, notifications and errors", async () => {
  const init = await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, tools);
  assert.equal((init!.result as { serverInfo: { name: string } }).serverInfo.name, "bloomie");
  assert.equal(await handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, tools), null);
  const list = await handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, tools);
  assert.deepEqual((list!.result as { tools: { name: string; annotations: unknown }[] }).tools.map((t) => [t.name, t.annotations]), [["get_plan", { readOnlyHint: true }]]);
  const call = await handleRpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_plan", arguments: { from: "2026-12-13" } } }, tools);
  const text = (call!.result as { content: { text: string }[] }).content[0].text;
  assert.match(text, /Long run 40 min/);
  assert.match(text, /2026-12-13/);
  assert.equal(((await handleRpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "delete_all" } }, tools))!.error as { code: number }).code, -32602);
  assert.equal(((await handleRpc({ jsonrpc: "2.0", id: 5, method: "resources/list" }, tools))!.error as { code: number }).code, -32601);
});

test("MCP tokens: only the hash is kept, and only the right token matches", () => {
  const t = newToken();
  const h = hashToken(t);
  assert.ok(t.startsWith("blm_") && t.length > 30);
  assert.equal(tokenMatches(t, h), true);
  assert.equal(tokenMatches(`${t}x`, h), false);
  assert.equal(tokenMatches(null, h), false);
  assert.equal(tokenMatches(t, null), false);
});
