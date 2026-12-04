# DC Hub power for Kiro

The orchestration layer for data center and energy intelligence. Find power. Find land. Find fiber. Find capacity.

This directory is a [Kiro power](https://kiro.dev/docs/powers/) in the
[Agent Plugins](https://agent-plugins.org) format. It connects Kiro to the
remote DC Hub MCP server at `https://dchub.cloud/mcp` (Streamable HTTP) for live
data center market, power and grid, interconnection queue, energy price, fiber
and site selection data. Nothing runs locally.

## Contents

| File | Purpose |
| --- | --- |
| `plugin.json` | Power manifest: name, version, description, author, license and activation keywords |
| `mcp.json` | MCP server configuration: `dchub`, `streamable-http`, `https://dchub.cloud/mcp` |
| `skills/dc-hub-live-data/SKILL.md` | Which DC Hub tool to call for which question, and how to cite the results |

## Install

- In Kiro: Powers panel → **Add Custom Power** → **Import power from GitHub**, and
  enter `https://gitlab.com/azmartone671/dchub-mcp-server/-/tree/main/kiro-power`.
- From a local clone: Powers panel → **Add Custom Power** → **Import power from a
  folder**, and select this `kiro-power` directory.

The power activates when a conversation mentions its keywords, for example
"data center", "site selection", "interconnection queue" or "energy prices".

## Authentication

None is needed: `DCHUB_API_KEY` is optional, and calls without a key return
previews. To use a key, add an `X-API-Key` header to the `dchub` server; keys
are at https://dchub.cloud/connect.

## Example prompts

- "Rank US markets for a 200 MW AI campus."
- "How deep is the PJM interconnection queue right now?"
- "Compare water and disaster risk for sites near Phoenix and Dallas."
- "What are electricity prices in Texas, and how deep is the ERCOT queue?"
- "Which fiber routes and subsea cables land near Virginia Beach?"

## Privacy policy

https://dchub.cloud/privacy

## Support

- Email: jonathan@dchub.cloud
- Support page: https://dchub.cloud/support
- Issues: https://gitlab.com/azmartone671/dchub-mcp-server/-/work_items

## License

MIT. See [LICENSE](LICENSE).
