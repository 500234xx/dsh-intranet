# Intranet Windows desktop

English | [中文](README.zh.md)

This guide implements [PRD-desktop-v1.md](PRD-desktop-v1.md). The installer connects only to the intranet model configured by the user. It does not sign in to DeepSeek or request `deepseek.com`, `deepseeksvc.com`, the otel collector, or update servers.

The upstream baseline is deepseek-ai/deepseek-harness (`@deepseek-ai/dsh` 0.2.2-rc.2). Removed plugin sources remain in the repository. Removal applies to the composed desktop profile and installation copy, so future upstream merges do not require resolving conflicts in each disabled plugin directory.

## Changed files

| File | Purpose |
|---|---|
| `packages/boot/app-boot/src/intranet-desktop.ts` | Removal lists, setup provider configuration, patch cleanup, installation-package removal, and public-host cleanup |
| `packages/boot/app-boot/src/compatibility-preflight.ts` | Remove disabled runtime entries only for the `desktop` profile and reduce `web` to `fetchProvider: http` |
| `packages/boot/app-boot/tests/intranet-desktop.spec.ts` | Runtime entries, default patches, public hosts, and outbound assertions |
| `apps/desktop/src/project-manager.ts` | Initialize the desktop profile with the welcome notice acknowledged, `credentialOnboarding: false`, and `web.fetchProvider: http` |
| `apps/desktop/src/welcome-api.ts` | Model name, API address, and Key setup fields |
| `apps/desktop/src/welcome-backend.ts` | Save provider `intranet` and the default model without calling `deepseek-account` |
| `apps/desktop/src/welcome-window.ts` | Setup-window IPC |
| `apps/desktop/src/preload-welcome.ts` | Renderer bridge |
| `apps/desktop/src/client/WelcomePage.tsx` | Three input fields |
| `apps/desktop/src/locale.ts` | Setup copy |
| `apps/desktop/renderer/welcome.css` | Input spacing |
| `apps/desktop/src/main.ts` | Startup without waiting for an account; no check-for-updates menu |
| `apps/desktop/src/update-coordinator.ts` | Default updater does not load `electron-updater` or contact update servers |
| `apps/desktop/package.json` | Keep `electron-updater` as a development dependency outside the installer |
| `apps/desktop-host/package.json` | Keep `dsh-deepseek-account` as a development dependency outside the Host runtime |
| `apps/desktop/scripts/intranet-artifact.mjs` | Check the real ASAR and unpacked files, reject removed packages and public hosts, and write a scan report |
| `packages/client/ui-settings-models/src/client/ProviderEditor.tsx` | Write the intranet Key to Authorization, preserve it on blank input, and create no API key reference |
| `apps/desktop/scripts/electron-builder-config.mjs` | Clean the installation copy and exclude disabled packages; omit mandatory-update policy from unsigned installers |
| `apps/desktop/scripts/desktop-package-environment.mjs`, `desktop-package-environment.d.mts` | `localWindowsPackageEnvironment` supplies unsigned Windows defaults without reading `.env.windows`; unsigned packaging does not parse mandatory-update policy |
| `apps/desktop/scripts/package-target.ts` | Use local defaults for `--unsigned` on both platforms |
| `apps/desktop/tests/intranet-authorization.spec.ts` | Assert unchanged Authorization values against a local mock server |
| `apps/desktop/tests/desktop-package-environment.spec.ts`, `installer-packaging.spec.ts` | Windows defaults, unsigned policy omission, and installer metadata without policy |
| `apps/desktop/tests/welcome-*.spec.ts`, `welcome-flow.e2e.ts`, `welcome-renderer.client.spec.tsx`, `main-startup.spec.ts` | Setup-page and menu behavior |
| `.github/workflows/intranet-windows-installer.yml` | Unsigned Windows installer |
| Upstream workflows in `.github/workflows/` that previously ran automatically on PRs or master | Path filters require `.github/run-upstream-ci` before running |

Protected plugins and the PRD's uncertain list remain unchanged: `ui-brand-official`, `harness-dev-context`, `client-hmr`, `ui-sidebar-browser`, `session-title-llm`, `mcp-manager`, `office-kit`, and `skill-office`. The plugin manager remains available.

Crash diagnostics remain local and are not uploaded. Operation records also append only to local diagnostic files.

## Merge upstream

1. Merge upstream `master`. Resolve conflicts in the files above rather than disabled plugin source directories.
2. If upstream changes plugin IDs in `cordis.patch.yml`, update `INTRANET_REMOVED_ENTRY_IDS` and `INTRANET_REMOVED_PACKAGES` accordingly.
3. Run `packages/boot/app-boot/tests/intranet-desktop.spec.ts`. It rewrites the current base and web-app patches and asserts that removed IDs and public hosts are absent.
4. Do not add `.github/run-upstream-ci` unless this fork needs the full upstream CI.

## Configure a model

The setup page opens when the intranet provider is missing its model name, address, or Key. The editable model name defaults to `qwen38-27b`. Enter the API address through the gateway prefix, for example `http://<主机>:19000/lmp-cloud-ias-server/api/llm`; the application appends `/chat/completions`. Do not include `/chat/completions` in the configured address.

Key is the complete `Authorization` header value. Include `Bearer ` yourself when required; the application adds no prefix. `Bearer x` sends `Bearer x`, and `x` sends `x`.

Saving creates provider `intranet` (`api: openai-completions`, `contextWindow: 200000`, `maxTokens: 100000`) and sets `agent-default-model`. Key stays in local profile settings and never enters the repository. The Models settings page edits the three values, context window, and output limit. Its API key field writes the complete Authorization value, including Bearer when required; blank input preserves the saved value. Apply before discovering models. After changing a model ID, select the new model in the chat composer's model picker.

The web welcome notice is acknowledged through `ui-settings-general.welcomeNoticeVersion: 2026-09-28.1`, and `ui-settings-models.credentialOnboarding` is false.

## Install an external audit plugin

The plugin manager remains available. The audit plugin is maintained in another repository and is not changed here.

1. Fully quit the desktop application.
2. Install the offline package in the local desktop profile, whose default directory is `%USERPROFILE%\.dsh\profiles\desktop`:

```sh
dsh plugin --profile desktop add ./audit-plugin.tgz
```

`dsh plugin` passes arguments to that profile's pnpm. Local directories also accept pnpm-compatible `file:` paths. Reopen the application and enable the bundle on the Plugins page. If the application has not created the profile yet, open and quit it once before running the command.

## Build an installer

Locally:

```sh
pnpm install
pnpm --dir apps/desktop run package:win:x64:unsigned
```

Outputs are under `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`, with `-unsigned` in the filename. They have no code signature. Unsigned packaging does not read `.env.windows`, uses appId `com.deepseek.harness`, and embeds no update policy. Public settings such as compression can be supplied through environment variables, including `DSH_DESKTOP_WINDOWS_COMPRESSION_LEVEL=1`.

CI: `.github/workflows/intranet-windows-installer.yml` runs on pushes to `cursor/intranet-desktop-v1-98bf` and manual `workflow_dispatch`. It builds the same unsigned command on `windows-latest` and uploads the exe as artifact `dsh-intranet-windows-unsigned`.

During `afterPack`, the installer checks the actual `app.asar` dsh runtime, shell scripts, and configuration, including text unpacked into `app.asar.unpacked`. It rejects disabled packages and DeepSeek public hosts. Results are written to `resources/intranet-verification.json` and uploaded separately by CI. This static check does not replace Windows offline-startup and chat acceptance. Before packaging, CI runs regressions for intranet setup, Authorization, settings, and artifact checks.
