// A small read-only MCP server (JSON-RPC 2.0 over HTTP, the "streamable HTTP"
// transport without streaming) so Claude or ChatGPT in their own apps can read
// your Bloomie data. Four tools; nothing can be changed through it.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const PROTOCOL = "2025-06-18";
export type McpTool = { name: string; description: string; inputSchema: Record<string, unknown>; run: (args: Record<string, unknown>) => Promise<unknown> };
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => `blm_${randomBytes(24).toString("base64url")}`;
export function tokenMatches(given: string | null, storedHash: string | null): boolean {
  if (!given || !storedHash) return false;
  const a = Buffer.from(hashToken(given), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Answers one JSON-RPC message; null for a notification (no reply). */
export async function handleRpc(msg: Rpc, tools: McpTool[]): Promise<Record<string, unknown> | null> {
  const id = msg.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(-32600, "Invalid request");
  if (msg.id === undefined) return null; // notifications, e.g. notifications/initialized
  switch (msg.method) {
    case "initialize":
      return ok({ protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "bloomie", version: "1.0.0" }, instructions: "Read-only access to one athlete's Bloomie training data: today's state, activities, the plan and Insights. Nothing can be changed here; use the Bloomie app for that." });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true } })) });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const t = tools.find((x) => x.name === name);
      if (!t) return err(-32602, `Unknown tool ${name}`);
      try {
        const out = await t.run((msg.params?.arguments as Record<string, unknown>) ?? {});
        return ok({ content: [{ type: "text", text: JSON.stringify(out, null, 1).slice(0, 60000) }], isError: false });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true });
      }
    }
    default:
      return err(-32601, `Method not found: ${msg.method}`);
  }
}
