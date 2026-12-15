# Windows Desktop Packaging & Intranet Documentation Specification

## Purpose

定义 DSH 企业内网桌面版未签名 Windows 安装包 GitHub Actions CI 构建、完全断网启动可用性、仓库零密钥/真实内网 IP 安全边界，以及维护文档与上游合并指南的行为契约（对应 GitHub Issue `#7`）。

## Requirements

### Requirement: Unsigned Windows Installer CI Workflow
The repository SHALL provide a GitHub Actions workflow running on a Windows runner that builds an unsigned Windows installer without requiring code-signing certificates or public update origins and uploads the installer as a downloadable workflow artifact.

#### Scenario: Triggering Windows unsigned installer build in CI
- **WHEN** a maintainer triggers the intranet Windows packaging workflow in GitHub Actions
- **THEN** the workflow completes without signing secrets or public update endpoints and publishes the unsigned Windows installer artifact

### Requirement: Air-Gapped Startup, Zero Secrets, and Maintenance Ledger
The packaged Windows installer SHALL launch without fatal errors in a disconnected or intranet-only network, the repository SHALL contain zero API keys, tokens, real intranet IP addresses, or personal machine absolute paths, and `docs/intranet/README.md` SHALL document modified files, upstream merge steps, model and `Authorization` configuration, external offline plugin installation, and build instructions.

#### Scenario: Running repository hygiene check before commit
- **WHEN** a developer executes `python3 tools/intranet-check.py --strict`
- **THEN** the gate verifies zero secrets/private IPs/personal paths, valid relative links, upstream documentation gate compatibility, OpenSpec spec validity, and presence of required intranet maintenance docs

### Requirement: Xiaoxin Desktop Branding and Qingheng Dual-Theme Polish
The intranet desktop application SHALL ship with **「渝电小信」** branding (application/window title, tray label, welcome vector brand mark, Chinese default locale, pre-confirmed welcome notice, compact transcript view default editable in settings, and Qingheng light/dark CSS token polish) while keeping every upstream native geek setting accessible.

#### Scenario: Launching freshly installed Xiaoxin Desktop on Windows
- **WHEN** a user opens the freshly installed Windows package
- **THEN** the window title, tray tooltip, and welcome header display 「渝电小信」 in Chinese with consistent light/dark theme tokens and zero DeepSeek official brand or whale-account login prompts

### Requirement: Out-of-the-Box Pre-Bundled General Capabilities Matrix
The desktop installer SHALL ship out-of-the-box with the curated general capability set aligned with `dsh-web-intranet` semantic naming—4+1 general presets, 9 pure-offline general skills (`SKILL.md`), and sanitized offline general plugins (plus optional `dsh-univer-office@0.6.2` replacing `office-kit` when supplied)—all individually toggleable in native Plugin Manager without public network access.

#### Scenario: First-run verification of pre-bundled presets, skills, and plugins offline
- **WHEN** a user finishes onboarding on a completely disconnected workstation
- **THEN** the 4+1 general presets (`通用助手`, `公文与材料助手`, `PPT 助手`, `表格与数据助手`, `扩展开发助手`), 9 offline skills, and pre-bundled sanitized plugins (`dsh-md-plus`, `dsh-genui`, `dsh-ask-selection`, `dsh-message-rewind`, `share-image`, `meow-memory`, `gongwen-skill`, `dsh-doc-merge`, `dsh-kill-ai-slop`, `dsh-ppt`, `dsh-mindmap`, `dsh-xmind-excel`, plus `dsh-univer-office` when packaged) are immediately available with zero npm or CDN downloads

### Requirement: Build-Time Curated Plugin Closure Assembly
The desktop packaging pipeline SHALL fetch, sanitize, egress-audit (including `.py` and script files), and embed all curated offline community plugins listed in `apps/desktop/scripts/curated-intranet-plugins.json` into `resources/intranet-plugins/` inside the single Windows installer.

#### Scenario: Building Windows installer with curated Web-parity plugins
- **WHEN** CI runs `prepare-intranet-plugins.mjs --fetch --require-all` on `windows-latest` before packaging the installer
- **THEN** all 13 curated community plugins and their Windows x64 production dependencies are fetched, sanitized for zero public egress/telemetry/update checks, verified by `scanPluginDirectoryForEgress`, and embedded under `resources/intranet-plugins/` with zero `missing` entries in `intranet-plugins-manifest.json`

### Requirement: First-Boot Idempotent Plugin Seeding
The desktop startup lifecycle SHALL idempotently sync bundled plugin files from `resources/intranet-plugins/` into `$DSH_HOME/profiles/node_modules/` (keyed by manifest sync stamp) and activate default-enabled curated plugins plus official `session-titles` and `session-search` once per plugin ID, while respecting subsequent user disable or uninstall choices.

#### Scenario: First launch seeds default plugins without overriding later user toggles
- **WHEN** a user launches Xiaoxin Desktop for the first time (or upgrades from a previous build), and later disables one seeded plugin in Toolbox or native Plugin Manager
- **THEN** first launch copies bundled plugin files, activates default-enabled plugins, records their IDs in `.xiaoxin-seeded-plugins.json`, and subsequent launches NEVER re-enable a plugin the user disabled

### Requirement: Bundled Zero-Dependency dsh-open CLI Distribution
The desktop host package `packages/intranet/xiaoxin-desktop` SHALL ship a pure Python standard-library `dsh-open.py` CLI and cross-platform wrappers (`dsh-open`, `dsh-open.cmd`), install them idempotently under `$DSH_HOME/bin/`, prepend `$DSH_HOME/bin` to child shell `PATH`, and expose `DSH_OPEN_CLI` and `DSH_OPEN_BIN_DIR` in `shellEnv`.

#### Scenario: Agent shell invokes dsh-open CLI against loopback bridge
- **WHEN** an agent or bundled skill runs `dsh-open catalog --json` in a desktop shell session
- **THEN** `$DSH_HOME/bin` resolves the bundled `dsh-open` command and targets `DSH_OPEN_API_URL` (`http://127.0.0.1:18935/api/open/v1`) using only Python standard-library networking
