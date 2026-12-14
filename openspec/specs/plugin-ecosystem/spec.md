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
