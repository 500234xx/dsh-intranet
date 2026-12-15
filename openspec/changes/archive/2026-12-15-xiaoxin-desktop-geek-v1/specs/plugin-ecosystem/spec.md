# Spec Delta: plugin-ecosystem

## ADDED Requirements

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
