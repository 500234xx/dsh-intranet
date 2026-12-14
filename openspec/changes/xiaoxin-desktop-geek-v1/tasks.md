# Tasks — 渝电小信 · 桌面极客版（xiaoxin-desktop-geek-v1）

## 1. 开发基线与架构决策落档

- [x] 1.1 在开发环境就绪 Node >= 24.9 与 `pnpm@11.28.5`，在仓内执行 `pnpm install --frozen-lockfile` 并验证基线 `pnpm run typecheck`、`pnpm run verify-cordis-config` 与聚焦 `vitest` 可运行。
- [x] 1.2 新增不可变架构决策记录 `docs/intranet/adr/0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md`，定版「桌面主动拉云端、云端零反向感知」、本地 `127.0.0.1:18935` 双用途回环桥与 `dsh-univer-office@0.6.2`（`2027-02-03` 到期风险及可替换开关）三项取舍，并在 `docs/intranet/adr/README.md` 索引登记。

## 2. 公网模块物理裁剪与零外连防回归断言（Issues `#3`–`#6`）

- [x] 2.1 修改 `packages/bundle/base/cordis.patch.yml`、`packages/bundle/web-app/cordis.patch.yml` 与对应 `package.json`，物理移除 `llm-deepseek`、`llm-deepseek-account`、`deepseek-llm-api-extensions`、`deepseek-account`、`ui-settings-account`、`ui-account-notifications`、`session-log-deepseek`、`plugin-package-inventory-deepseek`、`session-telemetry-otel`、`desktop-product-telemetry`、`product-analytics`、`message-feedback`、`ui-message-feedback`、`web-search-deepseek` 与 `web-deepseek-api`，并将 `web` 收缩为仅 `fetchProvider: http`。
- [x] 2.2 修改 `packages/util/official-bundles/src/bundles.ts`，移出公网专属可选 bundle（`liveshare`、`forge-bundle`、`plugin-market-bundle`、`personalized-recommendations`），保留 `@deepseek-ai/dsh-cua-bundle`、`@deepseek-ai/dsh-experimental-session-search`、`@deepseek-ai/dsh-experimental-session-titles-bundle`、`@deepseek-ai/dsh-experimental-voice-input-bundle`、`@deepseek-ai/dsh-experimental-terminal-bundle` 与 `@deepseek-ai/dsh-experimental-tool-worktree`，确保 100% 保留桌面原生极客能力与 `PROTECTED_PLUGINS`。
- [x] 2.3 修改 `apps/desktop/package.json`、`apps/desktop/src/{main,update-*,mandatory-update-*,crash-report,operation-report*}.ts` 与 `apps/desktop-host/src/index.ts`，彻底物理移除 `electron-updater`、更新弹窗、强制更新门禁以及崩溃/操作上报逻辑。
- [x] 2.4 新增自动化零公网外连断言测试 `apps/desktop/tests/intranet-egress.spec.ts`（扫描 bundle patch、可选 bundle 清单、Electron 主进程与构建配置，断言零 `deepseeksvc.com` / `deepseek.com` 外连端点、OTel collector、更新源与公网 bundle 残留，同时验证原生极客能力未被误删），修复受裁剪影响的上游单测并跑通 `vitest`。
- [x] 2.5 更新 `docs/intranet/README.md` 改动文件账本，逐项记录本切片涉及的上游裁剪文件与合并注意事项。

## 3. 独立包 `packages/intranet/xiaoxin-desktop/` 与本地 `127.0.0.1:18935` 回环桥

- [x] 3.1 新建工作区包 `packages/intranet/xiaoxin-desktop/`（包名 `@deepseek-ai/dsh-intranet-desktop`，显式区分 Host / Client tsconfig faces、ESM 导出、Cordis `ctx.effect()` 生命周期与 locale 字典骨架），并在 `packages/util/official-bundles/src/bundles.ts` 的 `PROFILE_TEMPLATES.web` 尾部追加挂载且在 `apps/cli/package.json` 声明依赖，跑通 `pnpm run verify-cordis-config` 与 `pnpm run typecheck`。
- [x] 3.2 按 TDD 实现本地回环服务（默认绑定 `127.0.0.1:18935`，支持 `DSH_OPEN_LOOPBACK_PORT` 覆写与 `EADDRINUSE` 自动回退 `127.0.0.1:0`，将真实地址写入进程 `DSH_OPEN_API_URL`）：实现 `/local-llm/<nodeId>/*` 代理，支持 `OpenAI Chat Completions` / `Anthropic Messages`、精确完整路径免拼接与标准 baseURL 拼接、四类鉴权（无 / `Bearer ` / 原样 `Authorization` / 自定义 Header）、`extra_body` 合并，以及 `POST /api/xiaoxin-desktop/llm/probe` 的 `max_tokens=1` 直探测活。
- [x] 3.3 在同一回环服务上实现与 Web 版 `dsh-web-mcp.mjs` 路由一致的 `/api/open/v1/*` 转发：支持单向出站转发至可选「渝电小信 Web 底座（URL + `ak-*`）」（含 SSE 流式透传），支持本机单点服务（OCR / ASR / 文档转换 / `sgcc-bdc` 知识库 Token）覆盖转发，以及未配置能力时返回明确中文 JSON 的 HTTP `503`（Fail-Loud）。
- [x] 3.4 编写本地 mock 上游 LLM 与 mock Open Gateway 集成单元测试（覆盖原样 `Authorization`、自定义 Header、精确完整路径、`extra_body`、`max_tokens=1` 探针、`EADDRINUSE` 端口回退、单向云端转发与离线 `503` Fail-Loud），跑通全部新增测试。

## 4. 双模内网欢迎页与「内网模型与服务」设置面板（Issue `#2`）

- [x] 4.1 改造 `apps/desktop/src/{welcome-api,welcome-backend,welcome-window}.ts` 与 `apps/desktop/renderer/welcome.{html,css}`：彻底剥离 `deepseek-account`、`account-backend.ts` 与 `product-analytics`；将 `needsWelcome` 改为检查内网直连模型或已连通底座配置（或已有可用 `llm-pi-ai` 凭据）；实现「直连内网模型」（默认三框预填 `qwen38-27b` + 可展开 5 要素高级抽屉 + 测活）与「连接渝电小信底座」（URL + `ak-*` + 测活同步模型池）双页签及「跳过」入口，确保源码与安装包零预填地址/密钥。
- [x] 4.2 实现冷启动幂等默认设置初始化：在全新 `$DSH_HOME` 自动预确认 `ui-settings-general.welcomeNoticeVersion`、关闭 `ui-settings-models.credentialOnboarding` 并默认 `ui-chat.transcriptView: 'compact'`，且绝不覆写用户已有配置。
- [x] 4.3 在 `packages/intranet/xiaoxin-desktop/` Client face 实现「设置 → 内网模型与服务」面板：支持 5 要素内网模型增删改/一键测活/设为默认、可选连接「渝电小信 Web 底座」并一键同步模型池（保留用户自建直连模型），以及本机直连单点服务（OCR / 语音 / 文档转换 / 知识库 Token）配置；全部可见文案走 locale 字典并通过 `verify-client-ui-i18n`，同时保持上游原生 `Settings -> Models` 完整可用。
- [x] 4.4 补充 `welcome-backend`、`needsWelcome`、冷启动幂等初始化与设置面板交互单元测试，跑通 `vitest` 与 `verify-client-ui-i18n`。

## 5. 开箱即用通用能力矩阵、双源桌面工具箱、个人记忆与小信品牌

- [x] 5.1 在 `packages/intranet/xiaoxin-desktop/` 内置 4+1 通用数字员工预设（`通用助手`、`公文与材料助手`、`PPT 助手`、`表格与数据助手`、`扩展开发助手`，路径相对当前工作区、零 `/home/dsh/工作空间` 硬编码）与 9 项纯离线通用 `SKILL.md` 技能（首次初始化幂等释放到 `$DSH_HOME/skills/` 且不覆写用户自改技能）。
- [x] 5.2 实现纯本地「设置 → 个人记忆」管理 UI 与 Host API（直连本机 `.dsh-meow/memory.db` SQLite 执行列表、检索、编辑与删除，零云端依赖），并编写临时 SQLite 文件的 CRUD 单元测试。
- [x] 5.3 实现「双源桌面工具箱」UI 与 Host API：支持 100% 离线本地管理（预置插件启停、本地 `.tgz` 插件/业务应用交原生 `plugin-manager` 导入、`.zip`/`.md` 技能校验安装、`mcpServers` JSON 结构化编辑与自定义数字员工管理），并在已连 Web 底座时支持单向拉取已授权目录包；打通原生语音输入（`speechToText`）与公司知识库 MCP 工具指向本地 `127.0.0.1:18935` 回环桥。
- [x] 5.4 在 `apps/desktop/` 与 `packages/intranet/xiaoxin-desktop/` 完成「渝电小信（桌面版）」品牌落地（应用名、窗口标题、托盘提示、欢迎页矢量标识、中文默认语言与青衡浅/深双主题微调），并补充预设/技能释放器、工具箱本地导入与语音/知识库桥接单元测试。

## 6. 离线预装插件装配脚本、Windows 未签名 CI 与运维文档（Issue `#7`）

- [x] 6.1 新增 `apps/desktop/scripts/prepare-intranet-plugins.mjs`：在桌面构建期从指定本地离线插件源目录装配精选净化插件清单（含 `dsh-md-plus`、`dsh-genui`、`dsh-ask-selection`、`dsh-message-rewind`、`share-image`、`meow-memory`、`gongwen-skill`、`dsh-doc-merge`、`dsh-kill-ai-slop`、`dsh-ppt`、`dsh-mindmap`、`dsh-xmind-excel` 及可选默认开启的 `dsh-univer-office@0.6.2` 替代上游 `office-kit`），执行去公网/去更新/去遥测净化校验并清晰记录装配清单（缺失可选包时显式日志说明，绝不静默假装已装）。
- [x] 6.2 调整 `apps/desktop/scripts/electron-builder-config.mjs` 与 `prepare-package-set.ts` / `prepare-dsh.ts`：解除未签名 Windows 打包对公网更新 origin 与强制更新策略的阻塞校验，接入核心包闭包与预置离线插件目录，验证 Windows 打包配置 dry-run 产出无公网字段。
- [x] 6.3 新增 `.github/workflows/intranet-windows-package.yml`（运行于 `windows-latest` runner），执行依赖安装、内网门禁、桌面构建与未签名 Windows x64 安装包打包并上传构建产物（Artifact）。
- [x] 6.4 同步更新 `docs/intranet/README.md`（完整改动文件账本、5 要素模型与原样 `Authorization` 配置指南、可选连接渝电小信 Web 底座与单向拉取指南、`dsh-audit-plugin` 桌面本地安装及 OCR 桥接说明、上游合并指南、Windows 未签名打包步骤与未验证边界台账）。

## 7. 全量验收门禁、五维审查与未验证边界声明

- [x] 7.1 运行内网专项与 OpenSpec 强门禁：`python3 tools/intranet-check.py --strict`（覆盖 `I1`–`I7` 与 `openspec validate --all --strict --no-interactive`）及 `git diff --check`，确保 0 违规。
- [x] 7.2 运行受影响上游构建与校验：`pnpm run build:artifacts`、`pnpm run build:check`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run verify-cordis-config`、`pnpm run verify-client-ui-i18n`、`pnpm run test:docs`、`apps/desktop/tests/intranet-egress.spec.ts` 与全部新增/受影响 `vitest` 套件，留存原始命令输出摘要。
- [x] 7.3 按 `docs/intranet/review.md` 执行五维代码洁净度审查（聚焦公网裁剪彻底性、原样鉴权/精确路径行为、回环桥 Fail-Loud、上游冲突控制与用户数据保活），在交付报告与 `docs/intranet/README.md` 中如实列出未验证边界（例如 Windows 物理机安装器实机运行与内网真实大模型联调）。

## Workflow follow-up

- 全部勾选任务验收通过后，运行 `/openspec-archive-change` 将 `xiaoxin-desktop-geek-v1` 合入 `openspec/specs/` 并归档至 `openspec/changes/archive/`。
- 同步更新 `docs/intranet/spec.md` 修订记录并核验 `openspec validate --all --strict --no-interactive` 与 `openspec validate --archived --strict --no-interactive` 全绿。
