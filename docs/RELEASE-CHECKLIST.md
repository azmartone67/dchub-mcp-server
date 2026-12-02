# Release checklist (GitLab era, from 2026-12-01)

The GitLab pipeline for this repo runs `check`, `dchub-checks`, `smoke`, `hold-guard`
and `deploy-production`. It does **not** publish npm, a GitHub Release or the official
MCP registry entry. Those steps are manual and belong to the owner. Credentials never
go in chat, an MR, CI logs or this repo.

## 1. Release MR (Brain or any contributor)
- Bump the version in every file that carries it: `git grep -l '<old>' -- ':!CHANGELOG.md' ':!test/**'`
  (server.json twice, package.json, npm-launcher/package.json, `SERVER_VERSION` in
  server.mjs, mcp-server.json, smithery.yaml, gemini-extension.json, dxt/manifest.json,
  .codex-plugin, .cursor-plugin, plugins/*, integrations/copilot, integrations/packs/*).
- Regenerate: `node scripts/emit-pack-manifests.mjs --fix` and
  `node scripts/sync-tools-manifest.mjs --fix` (writes mcp-server.json and dchub.dxt).
- `node scripts/version-bump-justified.mjs --base <gitlab main>` must pass.
- Add the CHANGELOG entry at the top, under the new number. No prices, plan names or
  raw facility counts.
- The MR merges on a green pipeline. `deploy-production` ships the hosted server.

## 2. Verify live (Brain), with QA headers
`User-Agent: dchub-qa-readonly/0.1 (QA - exclude)` and `X-DCHub-QA: 1` on every call.
- `initialize` on `/mcp` and `/mcp/claude` reports the new version.
- `https://dchub.cloud/.well-known/mcp.json` reports the new version.
- The standing endpoint answers.

## 3. Publish (owner, by hand)
- npm: from `npm-launcher/`, `npm publish` under the owner's npm login.
- GitHub Release: tag `v<version>`, body = the CHANGELOG entry, attach `dchub.dxt`
  and `gemini-extension.json`.
- Official MCP registry: `mcp-publisher publish` with `server.json`.
- Then check the registry lists the new version as `isLatest`.
