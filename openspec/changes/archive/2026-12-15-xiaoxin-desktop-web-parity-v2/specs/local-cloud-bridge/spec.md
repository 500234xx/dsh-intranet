## ADDED Requirements

### Requirement: Dual-Prefix Web Hub Open-Gateway Compatibility
The loopback bridge and Web hub connectivity probes SHALL accept both plain platform origins and explicit `/services/platform` URLs, automatically negotiating between `/services/platform/api/open/v1/*` and `/api/open/v1/*`, and persisting the resolved prefix in `cloudHub.openApiPrefix`.

#### Scenario: User configures root Web platform origin without /services/platform suffix
- **WHEN** the user enters a root `dsh-web-intranet` URL `http://<intranet-host>:8000` and a valid `ak-*` key and clicks probe or save
- **THEN** the desktop client probes `/services/platform/api/open/v1/llm/v1/models` first (falling back to `/api/open/v1/llm/v1/models` on HTTP 404), records the resolved prefix in `cloudHub.openApiPrefix`, and forwards all subsequent `/api/open/v1/*` loopback requests using that prefix

### Requirement: Full Open-Gateway Domain and Streamable-HTTP MCP Forwarding
The loopback bridge SHALL classify and forward all `dsh-web-intranet` Open-Gateway domains (including `catalog`, `directory`, `mcp`, `library`, `idp`, `decision`, `collab`, `embedding`, `rerank`, `image`, `vision`, `speech`, `doc`, `kb`, and `llm`) while injecting stored credentials strictly in memory.

#### Scenario: Local MCP client connects to Web hub Streamable-HTTP MCP via loopback bridge
- **WHEN** a mounted local MCP server targets `http://127.0.0.1:18935/api/open/v1/<serviceId>/mcp`
- **THEN** the loopback bridge injects the stored `ak-*` credential in memory and streams JSON-RPC 2.0 responses back from the connected Web hub without exposing plaintext secrets in `mcp-servers.json`

### Requirement: Proportional Compaction Headroom and Realistic Model Defaults
`@deepseek-ai/dsh-compaction-basic` SHALL default to proportional headroom (`headroomRatio = 0.08`, capped at `65,536` tokens, mutually exclusive with explicit `headroomTokens`), and `xiaoxin-desktop` direct model nodes SHALL default to `contextWindow = 128,000` and `maxTokens = 16,384` to prevent premature double-compaction loops on 32K–200K intranet models.

#### Scenario: 128K intranet model avoids premature compaction loop
- **WHEN** a session routes to an intranet model with `contextWindow = 128,000` and default `maxTokens = 16,384` under default compaction config
- **THEN** the compaction trigger resolves to `101,376` tokens (79.2% of window) rather than `62,464` tokens, while a 1M-window model retains the exact `65,536`-token headroom cap
