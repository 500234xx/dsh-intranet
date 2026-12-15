## ADDED Requirements

### Requirement: Top-Level Left-Sidebar Desktop Toolbox Workbench
The client plugin `@deepseek-ai/dsh-intranet-desktop` SHALL register a top-level left-sidebar panel (`sidebar.panellist` and `main` slots) for the Desktop Toolbox alongside native chat and Plugins navigation, showing bundled curated plugin status, local skills, MCP servers, custom presets, offline `.tgz` install, and Web hub catalog tabs.

#### Scenario: User opens Desktop Toolbox directly from the left sidebar
- **WHEN** a user clicks the 「工具箱」 entry in the left sidebar
- **THEN** the main workspace renders the full-width Desktop Toolbox showing all bundled curated plugins (with installed/enabled status and quick jump to native Plugin Manager), local skills, MCP servers, custom presets, offline `.tgz` install, and Web hub catalog tabs without requiring navigation into Settings

### Requirement: Real Web Hub Catalog Sync and One-Click MCP Mounting
Desktop Toolbox SHALL pull live authorized entries from `dsh-web-intranet` endpoints `/api/open/v1/catalog`, `/api/open/v1/directory/presets`, and `/api/open/v1/directory/skills`, and SHALL provide one-click mounting of Web hub Streamable-HTTP MCP services through the local loopback bridge.

#### Scenario: Pulling authorized services and one-click mounting Web hub MCP
- **WHEN** the user refreshes the Web hub catalog in Desktop Toolbox while connected to a `dsh-web-intranet` hub and clicks mount MCP on an authorized open service
- **THEN** Desktop Toolbox pulls live entries from `/api/open/v1/catalog`, `/api/open/v1/directory/presets`, and `/api/open/v1/directory/skills`, and mounting an MCP service writes a `streamable-http` entry targeting `http://127.0.0.1:<bridgePort>/api/open/v1/<serviceId>/mcp` into `$DSH_HOME/mcp-servers.json` and activates it in `ctx.mcpManager`
