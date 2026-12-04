# Release checklist (GitLab era, from 2026-12-01)

The GitLab pipeline for this repo runs the checks and `deploy-production`, then
`publish-packages` (npm and the official MCP registry) and `gitlab-release` (tag
`v<version>` and the GitLab Release). Both do nothing when the version is already out.
**Merging a version bump is the publish**, so the owner approves the bump before it
merges. Credentials never go in chat, an MR, CI logs or this repo.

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

## 3. Check the publish
- `npm view dchub-mcp-server version repository.url` shows the new version and the GitLab repository.
- `https://registry.modelcontextprotocol.io/v0/servers?search=cloud.dchub` lists it as `isLatest`.
- https://gitlab.com/azmartone671/dchub-mcp-server/-/releases has `v<version>`.
- GitHub is frozen at 2.12.67 on purpose: no mirror push and no GitHub release.
- A failed `publish-packages` job usually means the npm token expired; the owner renews it.
