"use client";
// Creates a personal MCP token and shows it once, with the settings for Claude Desktop.
import { useState } from "react";
import { createMcpToken } from "@/app/settings/actions.ts";

export function McpToken({ url, hasToken }: { url: string; hasToken: boolean }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const config = token
    ? JSON.stringify({ mcpServers: { bloomie: { command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${token}`] } } }, null, 2)
    : "";
  return (
    <div>
      {token ? (
        <>
          <p className="small"><strong>Your token, shown once:</strong> <code style={{ wordBreak: "break-all" }}>{token}</code></p>
          <p className="small muted">Claude Desktop: Settings → Developer → Edit config, and add this to claude_desktop_config.json, then restart Claude:</p>
          <pre className="small" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{config}</pre>
          <p className="small muted">Apps that take a URL instead (a custom connector): {url}?token=… with your token. Anyone with the token can read your training data, so keep it private; making a new one stops the old one.</p>
        </>
      ) : (
        <button
          type="button"
          className="small-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setToken(await createMcpToken());
            } finally {
              setBusy(false);
            }
          }}
        >
          {hasToken ? "Make a new token (the old one stops working)" : "Make a token"}
        </button>
      )}
    </div>
  );
}
