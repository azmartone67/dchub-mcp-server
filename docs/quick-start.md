# Quick start by client

Endpoint for every client below: `https://dchub.cloud/mcp` (Streamable HTTP). `DCHUB_API_KEY` is optional; previews work with no key.

Start with `execute_plan`: one question about grid power, electricity prices or interconnection queues returns one dated, cited answer.

| Client | One line |
|---|---|
| Claude Code | `claude mcp add dchub --transport http https://dchub.cloud/mcp` |
| Codex CLI | `~/.codex/config.toml` (below; no sign-in at setup), or `codex mcp add dchub --url "https://dchub.cloud/mcp"`. If a browser sign-in opens, it is optional; close it and DC Hub still answers. |
| GitHub Copilot CLI | `copilot plugin marketplace add https://gitlab.com/azmartone671/dchub-mcp-server && copilot plugin install dchub@dchub` (server + skills), or `copilot mcp add --transport http dchub "https://dchub.cloud/mcp"` |
| Gemini CLI | `gemini mcp add --scope user --transport http dchub https://dchub.cloud/mcp`, then trust the folder when Gemini asks. Or `gemini extensions install https://gitlab.com/azmartone671/dchub-mcp-server` (some builds refuse git extension installs with a GIT_CONFIG_SYSTEM error; use the command above). |
| opencode | `opencode mcp add dchub --url "https://dchub.cloud/mcp"` |
| VS Code | `code --add-mcp '{"name":"dchub","type":"http","url":"https://dchub.cloud/mcp"}'`, or `.vscode/mcp.json` (below) |
| Cursor | [Add DC Hub to Cursor](https://cursor.com/install-mcp?name=dchub&config=eyJ1cmwiOiJodHRwczovL2RjaHViLmNsb3VkL21jcCJ9) |
| Windsurf / Devin Desktop | `mcp_config.json` (below) |
| Goose | `goose session --with-streamable-http-extension "https://dchub.cloud/mcp"` |
| Kiro | [Add to Kiro](https://kiro.dev/launch/mcp/add?name=dchub&config=%7B%22url%22%3A%22https%3A%2F%2Fdchub.cloud%2Fmcp%22%2C%22disabled%22%3Afalse%2C%22autoApprove%22%3A%5B%5D%7D) |
| LM Studio | [Add to LM Studio](https://lmstudio.ai/install-mcp?name=dchub&config=eyJ1cmwiOiJodHRwczovL2RjaHViLmNsb3VkL21jcCJ9) |

Each client has its own config key for a remote URL. A wrong key still parses as JSON, but the client ignores it and never connects, so use the exact shape for your client:

VS Code, `.vscode/mcp.json`:

```json
{
  "servers": {
    "dchub": { "type": "http", "url": "https://dchub.cloud/mcp" }
  }
}
```

Windsurf / Devin Desktop. Add to `~/.config/devin/mcp_config.json` (current Windsurf), or `~/.codeium/windsurf/mcp_config.json` on older versions.

```json
{
  "mcpServers": {
    "dchub": { "serverUrl": "https://dchub.cloud/mcp" }
  }
}
```

GitHub Copilot CLI, `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "dchub": { "type": "http", "url": "https://dchub.cloud/mcp", "tools": ["*"] }
  }
}
```

Codex CLI, `~/.codex/config.toml` (the first way in: it starts no sign-in at setup):

```toml
[mcp_servers.dchub]
url = "https://dchub.cloud/mcp"
```

Gemini CLI uses `httpUrl`, not `url`. Without `--scope user`, `gemini mcp add` writes to the current folder, and in a folder Gemini CLI does not trust yet it stops with "Cannot modify settings in an untrusted workspace"; a user-scope server stays disabled there until you trust the folder. Antigravity uses `serverUrl`. See [Install in the README](../README.md#install).

## A first question to try

```text
How soon can a 100 MW data center get grid power in ERCOT, and what are electricity prices there?
```

## Loading many MCP servers at once

The full catalog is large: its `tools/list` is over 200 KB. A host that loads several servers can use the 10-tool core profile at `https://dchub.cloud/mcp/core` instead. It is an alternate, not the default. See [core-profile.md](core-profile.md).
