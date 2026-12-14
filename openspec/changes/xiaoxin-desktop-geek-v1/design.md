# Design — 渝电小信 · 桌面极客版（xiaoxin-desktop-geek-v1）

## Context

参见 [proposal.md](proposal.md) 的背景与范围界定。当前 `500234xx/dsh-intranet` 处于上游 `deepseek-ai/deepseek-harness` tag `dsh-v0.2.2-rc.2` 基线：
- 上游 Electron 桌面壳（`apps/desktop/` + `apps/desktop-host/`）在冷启动时强依赖 `deepseek-account`（`welcome-backend.ts`）、内置 `electron-updater` 与强制更新策略（`mandatory-update-*` / `update-*`）、挂载了崩溃与操作上报（`crash-report.ts` / `operation-report*.ts`）；
- 上游组合包 `packages/bundle/{base,web-app}/cordis.patch.yml` 默认注入 `llm-deepseek*`、`deepseek-account`、`session-log-deepseek`、`plugin-package-inventory-deepseek`、`session-telemetry-otel`、`desktop-product-telemetry`、`product-analytics`、`message-feedback`、`web-search-deepseek`、`web-deepseek-api` 等公网模块；
- 同组织 Web 底座 `dsh-web-intranet` 已经跑通 5 要素精确路径大模型接入、开放能力网关 `/api/open/v1/*`（经容器回环 `127.0.0.1:18935` 消费）、4+1 通用数字员工、9+ 项纯离线 `SKILL.md` 技能、16 款净化纯离线插件与「渝电小信」青衡视觉体系；
- 业务插件 `dsh-audit-plugin` 已具备双端同源宿主，并在 `src/io/open-ocr.ts`、`src/io/process.ts` 原生支持 `DSH_OPEN_API_URL`（默认 `127.0.0.1:18935/api/open/v1`）。

本设计解决的核心问题是：**如何在不破坏上游可持续合并能力的前提下，把桌面版一次性打造成「原生极客能力 100% 保留 + 零公网外连 + 开箱即用通用能力 + 单向拉取云端底座」的「渝电小信 · 桌面极客版」**。

## Goals / Non-Goals

**Goals:**
- **零公网外连与可验证**：源码、运行时清单、打包产物均彻底清除公网依赖，并用自动化外连断言测试永久锁死防回退。
- **高内聚独立包、极小上游改动面**：全部内网新增功能收敛在 `packages/intranet/xiaoxin-desktop/`，不修改 `packages/llm/llm-pi-ai`、`packages/core` 等上游高频核心包。
- **一桥通吃（`127.0.0.1:18935`）**：复刻 Web 容器回环网关契约，一个本地 HTTP 服务同时承担「5 要素精确路径/自定义 Header/`extra_body` 本地大模型转发」与「单向拉取 Web 底座 `/api/open/v1/*` 或本地独立服务转发」。
- **桌面主动拉云端，云端零感知桌面**：所有云端联动均为桌面侧主动发起的单向出站 HTTP 请求，云端零反向连接、零专用数据库改造、零全员推广入口。
- **极客原生全保留 + 通用能力开箱即用**：不隐藏上游任何桌面/极客高阶能力，同时预置通用数字员工、离线技能与净化插件，安装完填好模型即可投入生产。

**Non-Goals:**
- 不在 `dsh-intranet` 内嵌任何垂直业务场景代码（审计等仍以 `.tgz` 外部安装）。
- 不改造 `dsh-web-intranet` 去做“云端远程控制桌面”或“桌面设备注册/心跳管理”。
- 不做 Windows EV 代码签名（v1 为 GitHub Actions Windows runner 产出的未签名安装包）。
- 不引入 Chromium 88 兼容层、JupyterHub 子路径、ISC_SSO、PostgreSQL 或 Docker 依赖。

## Decisions

### 决策 1：所有内网新增能力收敛到独立包 `packages/intranet/xiaoxin-desktop/`
- **方案**：在工作区新增 `@deepseek-ai/dsh-intranet-desktop`（目录 `packages/intranet/xiaoxin-desktop/`），同时导出 Host face（本地回环桥、模型与底座配置管理、个人记忆 SQLite 读写、本地工具箱/技能导入、通用预设与离线技能注册）与 Client face（设置内「内网模型与服务」「个人记忆」「桌面工具箱」及青衡品牌微调），在 `packages/util/official-bundles/src/bundles.ts` 的 `PROFILE_TEMPLATES.web.bundles` 末尾追加一行挂载，并在 `apps/cli/package.json` 声明依赖使其自动进入 `prepare-package-set.ts` 的桌面核心闭包。
- **替代方案及否决原因**：如果直接把功能写散到 `packages/client/ui-settings-*`、`packages/llm/llm-pi-ai` 等 10+ 个上游包中，每次合并上游新版本都会产生大面积冲突；集中为单一独立包可将上游文件触点控制在最小范围。

### 决策 2：通过本地 `127.0.0.1:18935` 回环桥统一承接「Web 同款 5 要素精确路径模型」与「单向云端开放网关」
- **方案**：`packages/intranet/xiaoxin-desktop` 宿主启动时监听仅限本机回环的 `127.0.0.1:18935`（支持 `DSH_OPEN_LOOPBACK_PORT` 覆盖，端口冲突时动态回退可用回环端口并把真实地址写入宿主内存与子进程环境 `DSH_OPEN_API_URL`）：
  1. **`/local-llm/<nodeId>/*`**：将用户在「内网模型与服务」中配置的 5 要素模型节点以标准 OpenAI / Anthropic 协议暴露给上游 `llm-pi-ai`；转发时按节点设置决定「精确完整路径直发（不拼 `/chat/completions`）」或「标准 baseURL 拼接」、精确注入 `none / Bearer / 原样 Authorization / 自定义 Header（如 TSAK-Authorization）`、合并 `extra_body` JSON（如 `enable_thinking: false`），并提供 `POST /api/xiaoxin-desktop/llm/probe` 执行 `max_tokens=1` 直探测活。
  2. **`/api/open/v1/*`**：与 Web 版 `dsh-web-mcp.mjs` 保持 100% 路由一致。若用户配置了可选「渝电小信 Web 底座（URL + `ak-*`）」，透明注入认证头转发至 `<hubUrl>/api/open/v1/*`（支持 SSE 流式透传）；若用户配置了本机直连单点服务（如独立内网 OCR / ASR / `sgcc-bdc` 知识库 Token），优先按单点配置转发；未配置时直接返回 HTTP `503` 结构化中文错误（Fail-Loud）。
  3. **零改动上游 `llm-pi-ai`**：上游 `llm-pi-ai` 只需把 `intranet`（或 `xiaoxin-*`）provider 的 `baseURL` 指向本机回环代理（对于标准 `openai-completions` + `headers.Authorization` 场景也完全兼容直接直连），同时保留上游原生 `Settings -> Models` 给极客自由直配。
- **替代方案及否决原因**：若直接修改 `packages/llm/llm-pi-ai` 增加 exact-URL / `extra_body` / `max_tokens=1` 探针，会大幅侵入上游高频变更的 LLM 适配层且无法复用同一条通道去接 Web 底座的 OCR/语音/知识库；本地回环桥同时解决两类问题且对上游 `llm-pi-ai` 零改动。

### 决策 3：Electron 欢迎页双模改造与零 `deepseek-account` 启动
- **方案**：
  - 修改 `apps/desktop/src/welcome-api.ts`、`welcome-backend.ts`、`welcome-window.ts` 与 `apps/desktop/renderer/welcome.{html,css}`：彻底剥离 `deepseek-account`、`account-backend.ts` 与 `product-analytics` 依赖；
  - 欢迎页显示条件改为：`needsWelcome` 仅检查是否存在已就绪的内网直连模型或已连通的云端底座配置（或用户已有任意可用的 `llm-pi-ai` provider 凭据），不再检查 DeepSeek 登录态；
  - 欢迎页提供两页签：默认「直连内网模型」（模型名默认 `qwen38-27b`、API 地址、Key 原样透传，展开「高级」可配协议/精确路径/自定义 Header/`extra_body`，支持一键测活）与「连接渝电小信底座」（底座地址 + `ak-*` 密钥，支持一键测活并同步底座模型池）；支持「跳过（稍后在设置配）」。
  - 启动期自动写入 `ui-settings-general.welcomeNoticeVersion`、`ui-settings-models.credentialOnboarding: false` 与默认 `ui-chat.transcriptView: 'compact'`（仅首次初始化，绝不覆盖用户已改配置）。

### 决策 4：公网模块物理删除与极客原生能力保护边界
- **方案**：
  - 在 `packages/bundle/base/cordis.patch.yml` 与 `packages/bundle/web-app/cordis.patch.yml` 及对应 `package.json` 中物理删除：`llm-deepseek`、`llm-deepseek-account`、`deepseek-llm-api-extensions`、`deepseek-account`、`ui-settings-account`、`ui-account-notifications`、`session-log-deepseek`、`plugin-package-inventory-deepseek`、`session-telemetry-otel`、`desktop-product-telemetry`、`product-analytics`、`message-feedback`、`ui-message-feedback`、`web-search-deepseek`、`web-deepseek-api`（`web` 条目改为仅 `fetchProvider: http`）。
  - 在 `packages/util/official-bundles/src/bundles.ts` 中将公网专属可选 bundle（`liveshare`、`forge-bundle`、`plugin-market-bundle`、`personalized-recommendations`）移出 `OPTIONAL_BUNDLES`，保留 `@deepseek-ai/dsh-cua-bundle`、`@deepseek-ai/dsh-experimental-session-search`、`@deepseek-ai/dsh-experimental-session-titles-bundle`、`@deepseek-ai/dsh-experimental-voice-input-bundle`、`@deepseek-ai/dsh-experimental-terminal-bundle`、`@deepseek-ai/dsh-experimental-tool-worktree`。
  - 在 `apps/desktop/` 中移除 `electron-updater` 依赖及更新检查/强制更新窗口/崩溃与操作报告上传（`apps/desktop/src/main.ts`、`apps/desktop-host/src/index.ts`、`apps/desktop/scripts/electron-builder-config.mjs`），解除 Windows 未签名构建对 `DSH_MANDATORY_UPDATE_POLICY` 与公网更新 origin 的强校验。
  - 新增 `apps/desktop/tests/intranet-egress.spec.ts`：静态扫描打包配置、bundle patch、optional bundles 与 Electron 主进程，断言零 `deepseeksvc.com`、`deepseek.com`（代码外连端点）、OTel collector 与更新服务器地址残留。

### 决策 5：开箱即用预置通用能力矩阵与 `dsh-univer-office` 装配机制
- **方案**：
  - **内置进 `packages/intranet/xiaoxin-desktop/`**（零外部网络依赖、随核心闭包打包）：
    - 4+1 通用数字员工预设（`通用助手`、`公文与材料助手`、`PPT 助手`、`表格与数据助手`、`扩展开发助手`，复用 `dsh-web-intranet` 提示词并移除 `/home/dsh/工作空间` 硬编码改为相对当前工作区）；
    - 9 项纯离线标准 `SKILL.md` 技能（同步自 `dsh-web-intranet` 通用办公技能与 `skill-dsh-intranet-spec`，首次初始化幂等释放到 `$DSH_HOME/skills/` 且不覆盖用户已自定义版本）；
    - 个人记忆管理 UI（直连本机 `.dsh-meow/memory.db`）与双源桌面工具箱 UI（本地导入 `.tgz`/`.zip`/`mcpServers` + 可选单向拉取云端底座能力目录）。
  - **随安装包预置的精选净化第三方离线插件**（构建期由 `apps/desktop/scripts/prepare-intranet-plugins.mjs` 从离线插件目录或镜像源预拉取、执行去公网/去遥测/去更新净化后预装入桌面默认 profile，用户仍可在原生「插件管理」自由启停或卸载）：
    - 含 `dsh-md-plus`、`dsh-genui`、`dsh-ask-selection`、`dsh-message-rewind`、`share-image`、`meow-memory`、`gongwen-skill`、`dsh-doc-merge`、`dsh-kill-ai-slop`、`dsh-ppt`、`dsh-mindmap`、`dsh-xmind-excel`，以及可选默认开启的 `dsh-univer-office@0.6.2`（装配时禁用上游 `office-kit`/`skill-office`/`tool-office` 避免冲突；未提供 `dsh-univer-office` 离线包输入时平滑保留上游 `office-kit`，构建清晰留痕不静默失败）。
- **与审计插件 `dsh-audit-plugin` 的衔接**：桌面端无需修改审计源码即可通过原生「插件管理」或「桌面工具箱」导入 `@dsh-audit/desktop-plugin` / `dsh-web-audit` `.tgz`；宿主自动向插件环境暴露 `DSH_OPEN_API_URL=http://127.0.0.1:18935/api/open/v1`，连底座时审计插件的扫描件 OCR/文档转换自动走底座网关，被审原件 100% 留在本机硬盘。

## Risks / Trade-offs

- **[Risk] `dsh-univer-office@0.6.2` 商业许可存在 `2027-02-03` 到期检查且包体 ~37MB** → **Mitigation**: 在 `docs/intranet/adr/0001-*.md` 明确登记该风险与到期日；装配脚本将 `dsh-univer-office` 设为显式配置项，未来 Web 底座切换纯开源编辑器后桌面端同步替换。
- **[Risk] 当前云端开发机为 Node 22.23.5，而 `dsh-intranet` 要求 Node >= 24.9 且尚无 `node_modules`** → **Mitigation**: 实施前优先在开发环境安装 Node 24（如 via nvm）并安装依赖以跑通 `typecheck` / `lint` / `vitest` / `build:artifacts`；最终 Windows `.exe` 安装包由新建的 GitHub Actions `windows-latest` workflow 构建，所有未在 Windows 实机实测的边界均在 `docs/intranet/README.md` 未验证台账如实声明。
- **[Risk] 删除上游 `deepseek-account` / `llm-deepseek` / `message-feedback` / `electron-updater` 可能影响上游既有单测与快照** → **Mitigation**: 实施阶段先梳理受影响测试集，保留与内网行为相关的测试并按需更新/跳过仅测试被删公网功能的用例，且在改动账本与 PR 中逐项说明。
- **[Risk] 127.0.0.1:18935 本地端口在极客电脑上可能被其他进程占用** → **Mitigation**: 监听时优先绑定 `18935`（支持 `DSH_OPEN_LOOPBACK_PORT` 覆写），若遇 `EADDRINUSE` 自动回退绑定 `127.0.0.1:0` 随机端口，并将实际地址动态写入进程 `DSH_OPEN_API_URL` 与本地模型路由，避免启动崩毁。

## Migration Plan

1. 本变更为 `dsh-intranet` 首个内网桌面版基线落地，不涉及旧版内网桌面数据迁移；
2. 遵循 `plugin-ecosystem` 用户数据保活原则：桌面安装包首次初始化及后续升级只做增量/幂等配置写入，严禁清空或覆写用户已有 `$DSH_HOME` 中的会话、自定义模型、凭据、个人记忆或外部已装插件；
3. 落地后若某预置插件在新版上游出现兼容问题，用户可通过原生「插件管理」单独停用或通过安全恢复（`disableAllPlugins`）一键隔离，零数据损失。
