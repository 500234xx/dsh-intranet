# Intranet Onboarding & Model Configuration Specification

## Purpose

定义 DSH 企业内网桌面版（`500234xx/dsh-intranet`）首次启动内网配置页、自定义 `intranet` 模型提供方写入、`Authorization` 请求头原样透传、设置页修改入口，以及启动链路脱离 `deepseek-account` 强依赖的行为契约（对应 GitHub Issue `#2`）。

## Requirements

### Requirement: Three-Field Intranet Welcome Configuration Page
The desktop welcome flow SHALL offer two tabs—Direct Intranet Model (default, starting with empty model name, API URL, and Key inputs, plus an expandable advanced drawer) and Connect Xiaoxin Web Hub (hub URL + `ak-*` key)—SHALL prefill zero model names, URLs, or keys in source or installer, and SHALL remove all DeepSeek login and official API key controls.

#### Scenario: First launch on an unconfigured machine
- **WHEN** the user launches the intranet desktop application with neither a configured direct intranet model nor a connected Xiaoxin Web hub
- **THEN** the application displays the two-tab welcome page defaulting to Direct Intranet Model (with empty model name, API URL, Key inputs, and expandable advanced drawer) with zero DeepSeek login or official API key controls

#### Scenario: Subsequent launch after intranet provider is configured
- **WHEN** the user relaunches the application after saving a direct intranet model or connecting a Xiaoxin Web hub
- **THEN** the application skips the welcome configuration page and opens the main workspace directly without checking DeepSeek login status or `apiKeyEnv`

#### Scenario: First launch connecting directly to Xiaoxin Web hub
- **WHEN** the user switches to the Connect Xiaoxin Web Hub tab, enters the hub URL and `ak-*` key, and passes connection probing
- **THEN** the app enables the local `127.0.0.1:18935` bridge, registers the hub model routes, sets a default model, and enters the main workspace

### Requirement: Verbatim Authorization Header and Intranet Provider Persistence
The application SHALL write direct intranet models into local configuration (default `contextWindow: 200000`, `maxTokens: 100000`), set the selected route as `agent-default-model`, send configured auth verbatim (none, `Bearer `, raw `Authorization`, or custom header), keep secrets only in local DSH config/credentials, and keep upstream native `Settings -> Models` intact alongside the intranet panel.

#### Scenario: Sending chat request with and without Bearer prefix
- **WHEN** a user configures an intranet model with `Authorization: Bearer test-token`, raw `Authorization: test-token`, or custom header `TSAK-Authorization: test-token` and sends a chat message
- **THEN** the outbound HTTP request carries the exact configured header name and value verbatim without injecting an extra `Bearer ` prefix

#### Scenario: Pre-confirming upstream onboarding prompts
- **WHEN** the desktop host initializes a clean user home for the intranet desktop edition
- **THEN** web welcome notice confirmation (`ui-settings-general.welcomeNoticeVersion`) is pre-acknowledged, `ui-settings-models.credentialOnboarding` is set to `false`, `ui-chat.transcriptView` defaults to `'compact'` without overwriting existing user choices, and the host requires neither `deepseek-account` nor `@dsh-audit/llm-endpoint-provider`

#### Scenario: Geek edits raw providers in upstream Settings -> Models
- **WHEN** a user opens native `Settings -> Models` after onboarding
- **THEN** full upstream `llm-pi-ai` multi-provider and credential management remains available without interfering with the intranet configuration panel

### Requirement: Web-Aligned Five-Element Local Model Management and Direct Probing
The desktop settings SHALL provide an Intranet Models & Services panel implementing Web `/ops` five-element LLM onboarding (display name, upstream `model` ID, OpenAI/Anthropic protocol, auth mode, endpoint URL supporting base-URL or exact full-URL delivery via loopback proxy, plus `extra_body`), and SHALL probe health directly with a `max_tokens=1` request without requiring `/models`.

#### Scenario: Configuring a non-standard exact endpoint URL without /models
- **WHEN** a user adds an LLM node with exact URL `http://<intranet-host>:18064/llm/qwen38/flash`, custom header `TSAK-Authorization`, and `extra_body: {"enable_thinking": false}`, and clicks Test Connection
- **THEN** the local proxy sends a direct `max_tokens=1` probe to that exact URL with no `/chat/completions` suffix appended and reports concrete latency or error diagnostics
