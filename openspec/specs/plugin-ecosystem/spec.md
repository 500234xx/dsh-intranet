# Desktop Plugin Ecosystem & Protected Core Specification

## Purpose

定义 DSH 企业内网桌面版对上游核心受保护插件（`PROTECTED_PLUGINS`）的保护边界、外部离线业务插件（如 `dsh-audit-plugin`）的独立装载契约，以及桌面本体升级时的用户数据保护原则（对应 GitHub Issue `#1` 第 2.3–2.4 节）。

## Requirements

### Requirement: Preservation of Protected Core Plugins and Native Plugin Manager
The intranet desktop edition SHALL keep `plugin-manager` and all upstream `PROTECTED_PLUGINS` (`api-gateway`, `host-webserver`, `client-modules`, `client-connection`, `api-remotes`, `api-remote-access`, `typert-registry`, `tools`, `hmr`, `timer`) intact and functional, and SHALL NOT embed vertical business scenario code into `dsh-intranet`.

#### Scenario: Installing external audit plugin offline
- **WHEN** an operator installs an external plugin package (such as `@dsh-audit/desktop-plugin` from a local folder or offline `.tgz`) into the intranet desktop edition
- **THEN** the native plugin manager or plugin offline installer registers the plugin into user `DSH_HOME` without modifying the desktop application binary or requiring public internet access

### Requirement: User Data Preservation Across Desktop Upgrades
Upgrading or reinstalling the intranet desktop application binary SHALL preserve existing user data under `DSH_HOME` (sessions, workspace files, local model configuration, credentials, and installed external plugins).

#### Scenario: Upgrading intranet desktop installer on an existing workstation
- **WHEN** a user installs a newer intranet desktop version over an earlier version on Windows
- **THEN** previously configured `intranet` model settings, historical sessions, workspace files, and installed external plugins remain intact

### Requirement: Dual-Source Desktop Toolbox and Local Personal Memory Governance
The desktop application SHALL provide a Desktop Toolbox supporting offline local management (toggling bundled plugins, importing `.tgz` plugins and `.zip`/`.md` skills, editing `mcpServers` JSON, and managing custom presets), SHALL provide a pure-local `Settings -> Personal Memory` UI over local `.dsh-meow/memory.db`, and SHALL optionally pull authorized catalog items outbound from a connected Web hub.

#### Scenario: Importing a local skill zip or plugin tarball offline
- **WHEN** a user imports a standard `agentskills.io` `.zip` skill or native DSH `.tgz` plugin from local disk in the Desktop Toolbox with no network access
- **THEN** the desktop host validates and installs the skill under `~/.dsh/skills/` or installs the `.tgz` through native `plugin-manager` without calling any external registry

#### Scenario: Managing cross-session memory locally
- **WHEN** a user opens `Settings -> Personal Memory`
- **THEN** the UI reads, filters, edits, and deletes records directly from the local `.dsh-meow/memory.db` SQLite store with zero dependency on a Web platform backend

### Requirement: Local Execution of Audit Plugin with Optional Cloud Pull
Installing `dsh-audit-plugin` into the intranet desktop edition SHALL execute the audit host, 10-tool verifiable Read Receipt engine, and auditee file storage 100% locally on the user's PC (sensitive auditee archives never leave local disk), while automatically reusing the local `127.0.0.1:18935` bridge for optional outbound `doc/convert`, `vision/ocr`, and read-only shared reference pulls when connected to a Web hub, and degrading cleanly to standalone local parsing when offline.

#### Scenario: Running audit plugin on desktop with Web hub bridge enabled
- **WHEN** an auditor installs `dsh-audit-plugin` in desktop mode and connects the desktop bridge to a Web hub
- **THEN** auditee ZIP/RAR/PDF/OFD files remain on local disk while scanned pages can invoke `http://127.0.0.1:18935/api/open/v1/vision/ocr` and shared references can sync read-only without deploying local GPU OCR

### Requirement: Top-Level Left-Sidebar Desktop Toolbox Workbench
The client plugin `@deepseek-ai/dsh-intranet-desktop` SHALL register a top-level left-sidebar panel (`sidebar.panellist` and `main` slots) for the Desktop Toolbox alongside native chat and Plugins navigation, showing bundled curated plugin status and toggles, local skills, MCP servers, custom presets, offline `.tgz` install, and Web hub catalog tabs.

#### Scenario: User opens Desktop Toolbox directly from the left sidebar
- **WHEN** a user clicks the 「工具箱」 entry in the left sidebar
- **THEN** the main workspace renders the full-width Desktop Toolbox showing all bundled curated plugins (with installed/enabled status, toggle actions, and quick jump to native Plugin Manager), local skills, MCP servers, custom presets, offline `.tgz` install, and Web hub catalog tabs without requiring navigation into Settings

### Requirement: Real Web Hub Catalog Sync and One-Click MCP Mounting
Desktop Toolbox SHALL pull live authorized entries from `dsh-web-intranet` endpoints `/api/open/v1/catalog`, `/api/open/v1/directory/presets`, and `/api/open/v1/directory/skills`, and SHALL provide one-click mounting of Web hub Streamable-HTTP MCP services through the local loopback bridge.

#### Scenario: Pulling authorized services and one-click mounting Web hub MCP
- **WHEN** the user refreshes the Web hub catalog in Desktop Toolbox while connected to a `dsh-web-intranet` hub and clicks mount MCP on an authorized MCP service
- **THEN** Desktop Toolbox pulls live entries from `/api/open/v1/catalog`, `/api/open/v1/directory/presets`, and `/api/open/v1/directory/skills`, and mounting an MCP service writes a `streamable-http` entry targeting `http://127.0.0.1:<bridgePort>/api/open/v1/<serviceId>/mcp` into `$DSH_HOME/mcp-servers.json` and activates it in `ctx.mcpManager` (dynamically rewriting the loopback port on restart)
