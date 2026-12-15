# Air-Gap Pruning & Zero Public Egress Specification

## Purpose

定义 DSH 企业内网桌面版彻底删除公网依赖模块（DeepSeek 官方模型与账号界面、日志上报与遥测反馈、公网搜索、自动更新与强制更新策略）以及自动化零公网外连断言测试的行为契约（对应 GitHub Issue `#3`–`#6`）。

## Requirements

### Requirement: Physical Removal of Official DeepSeek Account and Model Plugins
The intranet desktop edition SHALL remove `llm-deepseek`, `llm-deepseek-account`, `deepseek-llm-api-extensions`, `deepseek-account`, `ui-settings-account`, and `ui-account-notifications` from runtime manifests, code wiring, and packaged installer artifacts rather than hiding them through configuration.

#### Scenario: Inspecting runtime manifest and settings UI
- **WHEN** the packaged intranet desktop application starts offline
- **THEN** none of the removed DeepSeek model or account plugins appear in the runtime manifest, installed resources, or settings interface

### Requirement: Removal of Telemetry, Feedback, Public Web Search, and Auto-Update
The intranet desktop edition SHALL remove `session-log-deepseek`, `plugin-package-inventory-deepseek`, `session-telemetry-otel`, `desktop-product-telemetry`, `product-analytics`, `message-feedback`, `ui-message-feedback`, Electron crash/operation reporting, `web-search-deepseek`, `web-deepseek-api`, `electron-updater`, and mandatory update enforcement, while retaining `web` with `fetchProvider: http` only.

#### Scenario: Running web fetch tool in intranet
- **WHEN** the agent invokes web capabilities in the intranet desktop edition
- **THEN** only HTTP fetch (`fetchProvider: http`) is available and no DeepSeek public search, telemetry collector, feedback button, or update prompt exists

### Requirement: Automated Zero Public Egress Assertion and Preserved Scope
The repository SHALL include an automated test asserting default configs, optional bundles, and desktop build outputs contain zero public egress hosts (`deepseeksvc.com`, `deepseek.com`, OTel, update origins) and omit public-only optional bundles (`liveshare`, `forge-bundle`, `plugin-market-bundle`, `personalized-recommendations`), while preserving all native desktop geek capabilities and settings.

#### Scenario: Automated egress assertion detects leaked public endpoint
- **WHEN** an upstream merge or local edit reintroduces a forbidden DeepSeek telemetry, search, account, update host, or public-only optional bundle into default configs or desktop build outputs
- **THEN** the automated egress assertion test fails loudly, names the offending file and token, and blocks acceptance

#### Scenario: Geek accesses native desktop capabilities offline
- **WHEN** a user opens the intranet desktop application in an air-gapped environment
- **THEN** local multi-workspace selection, Windows CUA bundle, local terminal, local browser tab, MCP `stdio`, scheduled tasks, `ptc-runtime`, `plugin-manager`, `PROTECTED_PLUGINS`, and all native model/shell/agent-loop/subagent/permission settings remain accessible
