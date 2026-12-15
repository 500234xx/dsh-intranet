# Proposal

- **GitHub Issue**: `#1`（统筹 `#2`、`#3`、`#4`、`#5`、`#6`、`#7`；2026-12-14 架构升级为「渝电小信 · 桌面极客版」）
- **涉及能力域**: `openspec/specs/intranet-onboarding`、`openspec/specs/local-cloud-bridge`（新增）、`openspec/specs/airgap-pruning`、`openspec/specs/plugin-ecosystem`、`openspec/specs/desktop-packaging`

## Why

企业内网已建成多用户 Web 平台底座 `dsh-web-intranet`（「渝电小信」，面向全体普通员工，零安装、云端隔离容器执行），但重度用户、专业审计人员与研发极客仍需要一个运行在本地 Windows 电脑的桌面版本：既能在完全断网或纯内网环境下直接读写本机大文件、调用 Windows Computer Use（CUA）操控本机软件、使用本地终端与 `stdio` MCP、自主灵活配置任意内网模型，又能开箱即用复用 Web 版已沉淀的通用办公能力，并在需要时**单向主动拉取** Web 底座的算力、知识库与能力目录。

同时，桌面版不面向全员推广，必须严守 **「桌面主动拉云端，云端零反向感知桌面」** 的单向架构原则——云端不主动连接桌面、不做反向推送或全员管理台侵入，从而将系统复杂度与跨仓耦合降到最低。

## What Changes

1. **彻底物理裁剪公网模块并保留全部桌面原生极客能力（`airgap-pruning`）**：从源码、运行时清单与打包产物中物理删除 DeepSeek 官方模型与账号界面、全部遥测/日志上报/消息反馈/Electron 崩溃与操作报告、DeepSeek 公网搜索（`web` 仅留 `fetchProvider: http`）、`electron-updater` 与强制更新策略，以及公网专属可选 bundle；新增自动化零公网外连断言测试；100% 保留桌面原生 CUA、本地多工作区、终端、本地浏览器、MCP、`schedule`、`ptc-runtime`、`plugin-manager`、`PROTECTED_PLUGINS` 与全部原生高阶设置面板（含 `ui-settings-models`）。
2. **新做「小信内网配置」并保留原生模型配置（`intranet-onboarding`）**：将首启欢迎页改造为双模内网配置页，默认提供「直连内网模型」三框极速上手（模型名、API 地址、Key 均默认留空零预填，Key 默认原样作为 `Authorization` 头）并可展开 Web 版同款 5 要素配置（协议 `OpenAI / Anthropic`、精确完整路径免拼接、鉴权模式 `无/Bearer/原样Authorization/自定义Header`、`extra_body` 思考/极速参数与 `max_tokens=1` 直探测活），同时在设置页提供独立「内网模型与服务」管理面板，与上游原生「设置 → 模型」并存互补。
3. **新增本地 `127.0.0.1:18935` 开放能力回环桥与单向云端拉取能力（`local-cloud-bridge`）**：在新增独立工作区包 `packages/intranet/xiaoxin-desktop/` 内实现与 Web 容器 `dsh-web-mcp.mjs` 同契约的本地回环代理 `127.0.0.1:18935`——用户可选填写「渝电小信 Web 底座地址 + `ak-*` 密钥」，单向拉取共享模型路由池、OCR（`vision/ocr`）、原生语音输入（`speech/asr`）、文档/OFD 转换（`doc/convert`）与公司知识库（`kb/spaces` & `kb/search`）；也支持本地直配上述单点服务或完全断网纯单机运行（未配置服务显式 Fail-Loud `503`）。
4. **新增「双源桌面工具箱」、个人记忆管理与审计插件本地执行衔接（`plugin-ecosystem`）**：提供纯本地可用的能力管理与工坊入口（本地导入/启停 `.tgz` 插件与业务应用、`.zip/.md` 技能、`mcpServers` JSON、自定义数字员工、直连本机 `.dsh-meow/memory.db` 的「设置 → 个人记忆」管理）；连上 Web 底座时可单向拉取已授权能力包。明确审计插件（`dsh-audit-plugin`）在桌面版采用「核查引擎 + 敏感原件 + UI 跑在本地电脑，公共参考库与扫描件 OCR 按需经本地 `127.0.0.1:18935` 桥单向复用云端」模式，本仓绝不混入审计业务代码。
5. **开箱即用预置通用能力矩阵、小信品牌与 Windows 未签名安装包 CI（`desktop-packaging`）**：统一桌面窗口/托盘/应用品牌为「渝电小信（桌面版）」与青衡浅深双主题微调；在独立包与打包期预置 4+1 通用数字员工、9 项纯离线通用技能及精选净化离线工作台插件（含可选预装 `dsh-univer-office@0.6.2` 替代上游 `office-kit`）；新增 GitHub Actions Windows x64 未签名安装包构建工作流，并完善 `docs/intranet/README.md` 改动账本与维护手册。

### 目标边界（In Scope / Out of Scope）

- **In Scope**：`dsh-intranet` 仓库内完成全部公网裁剪、双模配置与 5 要素本地模型代理、`127.0.0.1:18935` 单向回环桥、桌面工具箱与个人记忆、开箱即用通用插件/技能/数字员工预置、零外连断言测试与 Windows 未签名 CI。
- **Out of Scope**：不修改 `dsh-web-intranet` 或 `dsh-audit-plugin` 业务源码（仅保留单向协议兼容，后续如确需云端开放只读目录下载口再在对应仓库单独发起轻量 OpenSpec 提案）；不引入云端主动找桌面/远程控制/反向隧道；不加入多租户、ISC_SSO、审批流、代码签名或垂直业务代码；不误删 `PROTECTED_PLUGINS` 或原生 `plugin-manager`。

### 上游合并冲突控制策略

- **上游文件只做极小定点裁剪**：集中于 `packages/bundle/{base,web-app}/cordis.patch.yml`、`packages/util/official-bundles/src/bundles.ts`、`apps/desktop/src/`（welcome/update/telemetry/main）、`apps/desktop-host/src/` 与 `apps/desktop/scripts/`，不触碰 `packages/llm/llm-pi-ai/`、`packages/core/` 等上游高频演进核心。
- **全部内网新增能力收口至独立包**：所有新功能（5 要素本地模型路由与精确路径转发、本地 `127.0.0.1:18935` 回环桥、桌面工具箱/个人记忆 UI、4+1 通用数字员工、9 项离线技能、青衡主题与品牌注入）全部放入独立工作区包 `packages/intranet/xiaoxin-desktop/`，通过 `PROFILE_TEMPLATES.web` 尾部追加一行挂载，确保合并上游新 tag 冲突面最小。

## Capabilities

### New Capabilities
- `local-cloud-bridge`: 本地 `127.0.0.1:18935` 开放能力回环桥与单向拉取渝电小信 Web 底座（模型池、OCR、语音、文档转换、知识库）及纯单机 Fail-Loud 降级契约

### Modified Capabilities
- `intranet-onboarding`: 在三框极速上手基础上，扩展为 Web 版同款 5 要素直连模型管理（含精确完整路径、自定义 Header、`extra_body`、`max_tokens=1` 直探）与「直连模型 / 连接渝电小信底座」双模切换，并与上游原生「设置 → 模型」并存
- `airgap-pruning`: 补充裁剪公网专属可选 bundle（`liveshare` / `forge-bundle` / `plugin-market-bundle` / `personalized-recommendations`），并明确全量保留桌面原生极客能力与全部原生高阶设置面板
- `plugin-ecosystem`: 新增双源桌面工具箱（本地工坊 + 可选单向拉取云端目录）、纯本地「设置 → 个人记忆」管理以及审计插件经本地回环桥单向复用云端 OCR/公共参考库的解耦契约
- `desktop-packaging`: 新增「渝电小信」桌面品牌与青衡视觉主题、开箱即用预置通用数字员工/技能/离线插件矩阵（含 `dsh-univer-office` 装配策略）及 Windows 未签名 CI 验收细则

## Impact

- **受影响上游文件（极小收敛）**：`packages/bundle/base/cordis.patch.yml`、`packages/bundle/web-app/cordis.patch.yml`、`packages/bundle/*/package.json`、`packages/util/official-bundles/src/bundles.ts`、`apps/cli/package.json`、`apps/desktop/package.json`、`apps/desktop/src/{main,welcome-*,update-*,mandatory-update-*,crash-report,operation-report*}.ts`、`apps/desktop/renderer/welcome.*`、`apps/desktop-host/src/index.ts`、`apps/desktop/scripts/{electron-builder-config,prepare-dsh,prepare-package-set}.*`。
- **新增独立模块（零上游冲突）**：`packages/intranet/xiaoxin-desktop/`（宿主 + 客户端 + 预设 + 离线技能 + 品牌资源）、`apps/desktop/tests/intranet-egress.spec.ts`、`.github/workflows/intranet-windows-package.yml`、`docs/intranet/adr/0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md`。
- **跨仓零破坏**：`dsh-web-intranet` 无需任何反向回调或全员推广改动，直接使用现有 `/api/open/v1/*` 与 `ak-*`；`dsh-audit-plugin` 桌面端可继续纯本地离线运行，并天然兼容 `127.0.0.1:18935` 回环桥。
