# PRD: DSH intranet Windows desktop v1

English | [中文](PRD-desktop-v1.zh.md)

Date: 2026-11-13. Owner: junlin. Upstream: deepseek-ai/deepseek-harness master (`@deepseek-ai/dsh` 0.2.2-rc.2, MIT).

## 1. Goal

Maintain an intranet edition in private repository 500234xx/dsh-intranet, following upstream, and produce a Windows installer. The installed application must start in an offline intranet, connect only to the intranet model, and make no requests to DeepSeek or any public address.

Remove unused features from the code and installer; configuration-only hiding is insufficient. Concentrate changes in a small number of files to simplify upstream merges.

## 2. Scope (v1)

### 2.1 Remove

| Category | Content |
|---|---|
| DeepSeek content on the welcome page | Keep the page as intranet setup (2.2), removing DeepSeek sign-in and the official API Key entry |
| Account checks | Remove the mandatory startup account check around welcome-backend.ts line 125; neither startup nor welcome may depend on deepseek-account |
| DeepSeek models | llm-deepseek, llm-deepseek-account, deepseek-llm-api-extensions, deepseek-account |
| Account UI | ui-settings-account, ui-account-notifications |
| Reporting and telemetry | session-log-deepseek, plugin-package-inventory-deepseek, session-telemetry-otel (default destination dsh-otel-collector.deepseeksvc.com), desktop-product-telemetry, product-analytics, and Electron crash and operation reporting |
| Message feedback | message-feedback, ui-message-feedback |
| Public search | web-search-deepseek, web-deepseek-api; keep only fetchProvider: http on the web entry |
| Automatic updates | electron-updater and mandatory-update policy |

### 2.2 Intranet setup (adapted from welcome; revised by junlin on 2026-11-13)

- Preconfigure neither API address nor Key.
- Show exactly three inputs, as decided by junlin on 2026-11-13: model name (editable, default `qwen38-27b`), API address (for example `http://<ip>:19000/lmp-cloud-ias-server/api/llm`; DSH appends `/chat/completions`), and Key. Key is the complete `Authorization` header value. The user includes `Bearer ` when required; the program sends the value unchanged without adding a prefix. Tests have confirmed that provider `headers.Authorization` is sent unchanged and overrides the default Bearer header.
- Save custom provider `intranet` (api: `openai-completions`), set it as the default through agent-default-model, and enter the main UI. The three values must also be editable in Settings.
- Store Key only in local DSH configuration or credentials, never in the repository.
- Show setup when the intranet provider is incomplete: any missing model name, address, or Key. Do not use DeepSeek sign-in state or apiKeyEnv for this decision.
- Default contextWindow to 200000 and maxTokens to 100000. Hide them on setup and allow editing in Settings.
- Pre-acknowledge the web welcome notice through ui-settings-general.welcomeNoticeVersion and set ui-settings-models.credentialOnboarding: false.
- Do not require @dsh-audit/llm-endpoint-provider.

### 2.3 Retain an extension point

- The audit plugin is maintained in another repository and is unchanged here. Document installation of external plugins from a local package or offline tgz, and keep the plugin manager available.

### 2.4 Out of scope (v1)

- The web edition, planned separately for the following day.
- Code signing; junlin knows that the installer has no official signature.
- Removal of uncertain entries: ui-brand-official, harness-dev-context, client-hmr, ui-sidebar-browser, session-title-llm, mcp-manager, office-kit/skill-office. Keep them in v1.
- Changes to protected plugins: plugin-manager, api-gateway, host-webserver, client-modules, client-connection, api-remotes, api-remote-access, typert-registry, tools, hmr, timer, and the others in PROTECTED_PLUGINS.
- Additional security governance, approval flows, or multi-tenancy.

## 3. Acceptance criteria

1. CI builds the Windows installer on a GitHub Actions Windows runner and publishes a downloadable artifact.
2. First launch shows intranet setup with only model name, API address, and Key, without DeepSeek sign-in or official Key entry. Saving opens the main UI; subsequent launches open it directly; Settings can edit the three values.
3. The application starts without fatal errors offline or with intranet access only.
4. A fake Key and local mock server can complete chat. Requests reach `<地址>/chat/completions`, with exactly the user's Authorization value: `Bearer x` sends `Bearer x`, and `x` sends `x`.
5. Removed plugins appear in neither packaging outputs nor runtime entries. Removed account, feedback, and update UI does not appear.
6. Runtime makes no requests to deepseeksvc.com, deepseek.com, otel collectors, update servers, or other public addresses. Include an automated outbound assertion, such as scanning built artifacts and configuration for public domains, or intercepting network access in a startup smoke test.
7. Existing upstream tests covering changed behavior pass, or an explanation is provided. All new behavior has tests (TDD).
8. The repository contains no Key, token, or real intranet IP.
9. `docs/intranet/README.md` explains changed files, upstream merges, model and Bearer configuration, audit plugin installation, and installer builds.

## 4. Reference material

NOTES-插件条目与鉴权.md, provider.yml, disable.yml, dump-web.yml (configurations tested under the web profile), and screenshots.
