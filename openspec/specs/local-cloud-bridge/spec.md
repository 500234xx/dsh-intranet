# local-cloud-bridge Specification

## Purpose

定义「渝电小信 · 桌面极客版」内置的本地回环开放能力桥（`127.0.0.1:18935`）、单向主动拉取「渝电小信 Web 底座」（`/api/open/v1/*`）算力与能力目录契约，以及纯单机离线模式下的本地直连与 Fail-Loud 降级行为。

## Requirements

### Requirement: Unidirectional Desktop-Pulls-Cloud Architecture
The desktop application SHALL initiate all optional connections to a `dsh-web-intranet` hub strictly outbound from the user's machine using a user-supplied hub URL and `ak-*` or bearer token, SHALL NOT require cloud-to-desktop callbacks, reverse tunnels, or Web-side fleet management, and SHALL remain 100% functional standalone when no cloud hub is configured.

#### Scenario: Running fully standalone without a cloud hub
- **WHEN** the user leaves the optional cloud hub URL empty and configures only a direct intranet LLM
- **THEN** the desktop application starts, chats, runs local tools, and opens local workspaces with zero errors or background cloud polling

#### Scenario: Connecting desktop to an existing Web hub with ak-* key
- **WHEN** the user enters a reachable `dsh-web-intranet` URL and valid `ak-*` key in settings and clicks connectivity test
- **THEN** the desktop client verifies connectivity outbound over HTTP(S), stores the token only in local credentials/config, and unlocks shared cloud capabilities

### Requirement: Compatible 127.0.0.1:18935 Local Open-Gateway Loopback Bridge
The desktop host package `packages/intranet/xiaoxin-desktop` SHALL run a loopback-only HTTP bridge on `127.0.0.1:18935` (configurable via `DSH_OPEN_LOOPBACK_PORT`) serving `/api/open/v1/*` and `/local-llm/*`, forwarding `/api/open/v1/*` to the configured Web hub or standalone local endpoints, and returning Fail-Loud HTTP `503` Chinese JSON errors when a capability is unconfigured.

#### Scenario: Local skill or audit plugin invokes OCR via loopback bridge
- **WHEN** a skill script, `dsh-open`, or `dsh-audit-plugin` posts to `http://127.0.0.1:18935/api/open/v1/vision/ocr` while a Web hub or standalone OCR endpoint is configured
- **THEN** the loopback bridge injects stored credentials in memory (never exposing secrets to shell env) and streams the upstream response back to the caller

#### Scenario: Calling an unconfigured multimodal capability offline
- **WHEN** a caller invokes `http://127.0.0.1:18935/api/open/v1/speech/asr` with neither a Web hub nor a standalone speech endpoint configured
- **THEN** the loopback bridge responds with HTTP `503` and an actionable Chinese JSON message without fabricating fallback output

### Requirement: Pull-Based Model Pool, Voice Input, and Company Knowledge Base Reuse
When connected to a Web hub or configured with standalone service tokens, the desktop host SHALL allow one-click pulling of logical LLM tiers (such as `dsh-fast` and `dsh-default`) into local `llm-pi-ai` routes, SHALL wire native voice input (`speechToText`) to `127.0.0.1:18935/api/open/v1/speech`, and SHALL expose local MCP search tools querying `/api/open/v1/kb/{spaces,search}` or user-supplied `sgcc-bdc` tokens without modifying cloud code.

#### Scenario: Syncing logical model tiers from Web hub
- **WHEN** the user triggers model sync from a connected Web hub
- **THEN** the desktop host pulls available logical tiers from the hub's OpenAI-compatible `/api/open/v1/llm/v1/models` endpoint (or tier defaults), updates the `xiaoxin-cloud` provider in local settings, and preserves all user-authored direct model providers

### Requirement: Dual-Prefix Web Hub Open-Gateway Compatibility
The loopback bridge and Web hub connectivity probes SHALL accept both plain platform origins and explicit `/services/platform` URLs, automatically negotiating between `/services/platform/api/open/v1/*` and `/api/open/v1/*`, and persisting the resolved prefix in `cloudHub.openApiPrefix`.

#### Scenario: User configures root Web platform origin without /services/platform suffix
- **WHEN** the user enters a root `dsh-web-intranet` URL `http://<intranet-host>:8000` and a valid `ak-*` key and clicks probe or save
- **THEN** the desktop client probes `/services/platform/api/open/v1/llm/v1/models` first (falling back to `/api/open/v1/llm/v1/models` on non-auth mismatch), records the resolved prefix in `cloudHub.openApiPrefix`, and forwards all subsequent `/api/open/v1/*` loopback requests using that prefix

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
