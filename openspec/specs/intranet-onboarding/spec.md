# Intranet Onboarding & Model Configuration Specification

## Purpose

定义 DSH 企业内网桌面版（`500234xx/dsh-intranet`）首次启动内网配置页、自定义 `intranet` 模型提供方写入、`Authorization` 请求头原样透传、设置页修改入口，以及启动链路脱离 `deepseek-account` 强依赖的行为契约（对应 GitHub Issue `#2`）。

## Requirements

### Requirement: Three-Field Intranet Welcome Configuration Page
The desktop application SHALL repurpose the native welcome flow into a three-field intranet configuration page containing only model name (prefilled with `qwen38-27b` and editable), API base URL, and Key, SHALL NOT prefill any API base URL or Key in source code or installer artifacts, and SHALL remove DeepSeek login and official DeepSeek API key entry points from the welcome page.

#### Scenario: First launch on an unconfigured machine
- **WHEN** the user launches the intranet desktop application with any of intranet model name, API base URL, or Key missing
- **THEN** the application displays the intranet configuration page with only model name (prefilled `qwen38-27b`), API base URL, and Key inputs, without DeepSeek login or official API key controls

#### Scenario: Subsequent launch after intranet provider is configured
- **WHEN** the user relaunches the application after saving a complete intranet provider configuration
- **THEN** the application skips the welcome configuration page and opens the main workspace directly without checking DeepSeek login status or `apiKeyEnv`

### Requirement: Verbatim Authorization Header and Intranet Provider Persistence
The application SHALL write the saved fields into custom provider `intranet` (`openai-completions`, default `contextWindow: 200000`, `maxTokens: 100000`), set it as `agent-default-model`, send the entered Key verbatim in `headers.Authorization` without adding `Bearer `, keep Key only in local DSH config/credentials, and allow editing all three fields in settings.

#### Scenario: Sending chat request with and without Bearer prefix
- **WHEN** a user configures an API base URL and enters `Bearer test-token` or bare `test-token` as Key and sends a chat message
- **THEN** the application posts to `<base-url>/chat/completions` with the `Authorization` header equal to `Bearer test-token` or `test-token` verbatim, overriding default Bearer header assembly

#### Scenario: Pre-confirming upstream onboarding prompts
- **WHEN** the desktop host initializes a clean user home for the intranet desktop edition
- **THEN** web welcome notice confirmation (`ui-settings-general.welcomeNoticeVersion`) is pre-acknowledged, `ui-settings-models.credentialOnboarding` is set to `false`, and the host requires neither `deepseek-account` nor `@dsh-audit/llm-endpoint-provider`
