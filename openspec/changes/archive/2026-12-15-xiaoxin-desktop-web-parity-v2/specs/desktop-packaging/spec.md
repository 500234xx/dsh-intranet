## ADDED Requirements

### Requirement: Build-Time Curated Plugin Closure Assembly
The desktop packaging pipeline SHALL fetch, sanitize, egress-audit, and embed all curated offline community plugins listed in `apps/desktop/scripts/curated-intranet-plugins.json` into `resources/intranet-plugins/` inside the single Windows installer.

#### Scenario: Building Windows installer with curated Web-parity plugins
- **WHEN** CI runs `prepare-intranet-plugins.mjs --fetch --require-all` on `windows-latest` before packaging the installer
- **THEN** all 13 curated community plugins and their Windows x64 production dependencies are fetched, sanitized for zero public egress/telemetry/update checks, verified by `scanPluginDirectoryForEgress`, and embedded under `resources/intranet-plugins/` with zero `missing` entries in `intranet-plugins-manifest.json`

### Requirement: First-Boot Idempotent Plugin Seeding
The desktop startup lifecycle SHALL idempotently sync bundled plugin files from `resources/intranet-plugins/` into `$DSH_HOME/profiles/desktop/` and activate default-enabled curated plugins plus official `session-titles` and `session-search` once per plugin ID, while respecting subsequent user disable or uninstall choices.

#### Scenario: First launch seeds default plugins without overriding later user toggles
- **WHEN** a user launches Xiaoxin Desktop for the first time (or upgrades from a previous build), and later disables one seeded plugin in the native Plugin Manager
- **THEN** first launch automatically copies bundled plugin files, activates default-enabled plugins, records their IDs in `.xiaoxin-seeded-plugins.json`, and subsequent launches NEVER re-enable a plugin the user disabled

### Requirement: Bundled Zero-Dependency dsh-open CLI Distribution
The desktop host package `packages/intranet/xiaoxin-desktop` SHALL ship a pure Python standard-library `dsh-open.py` CLI and cross-platform wrappers (`dsh-open`, `dsh-open.cmd`), install them idempotently under `$DSH_HOME/bin/`, and expose `DSH_OPEN_CLI` and `$DSH_HOME/bin` in `shellEnv`.

#### Scenario: Agent shell invokes dsh-open CLI against loopback bridge
- **WHEN** an agent or bundled skill runs `dsh-open catalog --json` in a desktop shell session
- **THEN** `$DSH_HOME/bin` resolves the bundled `dsh-open` command and targets `DSH_OPEN_API_URL` (`http://127.0.0.1:18935/api/open/v1`) using only Python standard-library networking
