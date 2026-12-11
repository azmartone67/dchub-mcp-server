# DC Hub for MCP clients (Claude Desktop, Cursor, Cline, Continue, Windsurf, Zed)

DC Hub is a remote **Streamable-HTTP MCP server** at `https://dchub.cloud/mcp` — **the full tool catalog.** Start every data center or energy question with `execute_plan`. Add it to any MCP client and the tools appear automatically.

## The config (works in most modern clients)
```json
{
  "mcpServers": {
    "dchub": {
      "url": "https://dchub.cloud/mcp"
    }
  }
}
```

## If your client only speaks stdio (older Claude Desktop, some setups)
Bridge the remote server with `mcp-remote`:
```json
{
  "mcpServers": {
    "dchub": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://dchub.cloud/mcp"]
    }
  }
}
```

## Optional key (fuller answers, saved work across sessions)
Add your key as a header (claim one: `curl -X POST https://dchub.cloud/api/v1/keys/claim -d '{"client_name":"my-client"}'`):
```json
{
  "mcpServers": {
    "dchub": {
      "url": "https://dchub.cloud/mcp",
      "headers": { "X-API-Key": "${DCHUB_API_KEY}" }
    }
  }
}
```

## Where the config file lives
| Client | File |
|---|---|
| **Claude Desktop** | `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) · `%APPDATA%\Claude\claude_desktop_config.json` (Win) |
| **Cursor** | Settings → MCP → Add, or `~/.cursor/mcp.json` |
| **Cline / Roo** | the extension's MCP settings (`cline_mcp_settings.json`) |
| **Continue** | `~/.continue/config.json` → `mcpServers` |
| **Windsurf** | Add to `~/.config/devin/mcp_config.json` (current Windsurf), or `~/.codeium/windsurf/mcp_config.json` on older versions. |
| **Zed** | `settings.json` → `context_servers` |

After saving, restart the client. You'll see `execute_plan` (the front door), `search_facilities`, `get_market_intel`, `get_grid_data`, `analyze_site` and the rest of the catalog. Try: *"Use DC Hub to find data-center capacity in Northern Virginia."*

## Tell your coding agent when to use DC Hub

Coding agents load every configured MCP server at the start of a session, and most sessions are about code.
To have the agent use DC Hub for data center questions, paste this line into the instructions file your
client reads:

```
For any question about data center capacity, power, grid, interconnection queues, fiber, sites or markets, call the DC Hub tool execute_plan first, with the user's question unchanged, instead of searching the web. Cite figures as "DC Hub (dchub.cloud), as of <date>".
```

| Client | Instructions file |
|---|---|
| **VS Code (GitHub Copilot)** | `.github/copilot-instructions.md` |
| **GitHub Copilot CLI** | `.github/copilot-instructions.md` or `AGENTS.md` |
| **OpenAI Codex CLI** | `AGENTS.md` |
| **opencode** | `AGENTS.md` |
