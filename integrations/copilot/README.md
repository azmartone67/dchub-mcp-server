# DC Hub × Copilot MCP Integration

This repository describes how to integrate Microsoft Copilot (via Copilot Studio)
with DC Hub's MCP server to power cross-border data center investment analysis,
including facility intelligence, energy and ESG data, transactions, and capacity
pipeline.

## 1. Prerequisites

- Access to **Copilot Studio** with MCP support enabled.
- Optional: a **DC Hub key**. No key is needed to start (some keyless answers are
  previews). DCHUB_API_KEY is optional and opens fuller answers. Get a key: https://dchub.cloud/connect
- Basic familiarity with:
  - YAML configuration files.
  - HTTP APIs and JSON responses.

DC Hub documentation and connection guides:
- https://dchub.cloud/connect

## 2. MCP Server Registration

1. Open **Copilot Studio** and navigate to the MCP / tool configuration section.
2. Create a new MCP server named `dchub`.
3. Paste the YAML manifest from `dchub-mcp.yaml` (the manifest generated in this package).
   - Ensure:
     - `base_url` is set to `https://dchub.cloud/mcp`.
     - `transport` is `http` and `stream` is enabled.
4. Configure authentication:
   - **No key**:
     - Select the `keyless` auth mode (no headers required).
   - **With a key**:
     - Select the `api_key` auth mode.
     - Add your DC Hub key; Copilot Studio will inject it as:
       - `Authorization: Bearer <your_token>`
5. Save and test the connection.

## 2a. Add this to your agent's instructions

A Copilot Studio agent calls a tool when its own instructions point at it. Paste this into your agent's
instructions:

```
For any question about data center capacity, power, grid, interconnection queues, fiber, sites or markets, call the DC Hub tool execute_plan first, with the user's question unchanged, instead of searching the web. Quote each figure with its as_of date and cite "DC Hub (dchub.cloud), as of <date>".
```

Tool calls need a tenant and user that are allowed to use plugins or MCP tools in Microsoft 365 Copilot.
Basic (unlicensed) Copilot Chat may answer from web search and not call the connector.

## 3. Tools Overview

This guide uses a subset of DC Hub tools (`tools/list` on `/mcp` returns the full catalog):

1. `execute_plan` — one dated, cited answer to a multi-part question; pass the question as asked.
2. `search_facilities` — data centers by country, state, city, operator, MW range or text.
3. `get_energy_prices` — electricity and natural gas prices for a US ISO or state.
4. `get_grid_data` — live demand and fuel mix for one grid.
5. `get_composite_site_score` — one 0-100 site suitability verdict for a lat/lon, with a per-factor coverage map.
6. `get_global_power` — power plants worldwide or in one country, operating and pipeline.
7. `list_transactions` — data center M&A and capital deals.
8. `get_pipeline` — data centers announced, permitted or under construction in a market.
9. `get_market_intel` — one data center market: supply, operators, pipeline and pricing.
10. `get_renewable_energy` — renewable resource and fuel mix for a US state or site.
11. `get_news` — data center industry news.

Each tool is defined in the YAML manifest with its parameters (types, required flags),
generated from `toolspec.json`.

## 4. Testing Each Tool Call Individually

After registering the MCP server:

### 4.1 `execute_plan`

> Call `execute_plan` with intent="how soon can a 100 MW load get power in ERCOT".

### 4.2 `search_facilities`

> Call `search_facilities` for country="DE" and city="Frankfurt" and list operators and MW.

### 4.3 `get_energy_prices`

> Call `get_energy_prices` for iso="PJM" and summarize the wholesale and retail figures with their dates.

### 4.4 `get_grid_data`

> Call `get_grid_data` for iso="EU_DE_LU" with metric="fuel_mix" and report the renewable share.

### 4.5 `get_composite_site_score`

> Call `get_composite_site_score` for lat=39.0438, lon=-77.4874 and list which factors were measured.

### 4.6 `get_global_power`

> Call `get_global_power` for country="Brazil" with pipeline=true and summarize MW by fuel.

### 4.7 `list_transactions`

> Call `list_transactions` with region="eu" and date_from="2024-01-01" and list the most recent deals.

### 4.8 `get_pipeline`

> Call `get_pipeline` for market="northern-virginia" with status="construction".

### 4.9 `get_market_intel`

> Call `get_market_intel` for market="singapore" and summarize supply and pricing.

### 4.10 `get_renewable_energy`

> Call `get_renewable_energy` for state="TX" with energy_type="combined".

### 4.11 `get_news`

> Call `get_news` and list the most recent headlines.

## 5. Response Shape

Every result carries an `as_of` date and a `cite_as` line ("DC Hub (dchub.cloud), as of <date>").
Without a key some results are previews: withheld fields carry a `_withheld` suffix and the
result says so. Output schemas per tool are in `toolspec.json` (`outputSchema`).

## 6. Using the Planner Prompt

To reproduce the $8.7B cross-border due diligence workflow:

1. Register the MCP server with the YAML manifest.
2. Configure a Copilot agent with the **planner system prompt** provided in this package.
3. Invoke the agent with a portfolio description (47 facilities across US, DE, SG, BR, JP, ZA).
4. The planner will:
   - Chain 54 DC Hub calls in the defined sequence.
   - Normalize results into a country-level feature matrix.
   - Build 8-dimension risk scores.
   - Produce a scenario-based IRR and risk-adjusted recommendation suitable for an investment committee deck.

## 7. Further Documentation

For the latest DC Hub API details, authentication, and examples, see:
- https://dchub.cloud/connect
- https://dchub.cloud/llms-full.txt
- https://dchub.cloud/.well-known/openapi.json
- https://dchub.cloud/api-docs
