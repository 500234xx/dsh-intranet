# DSH 内网桌面版行为规格总览（v1 基线与 OpenSpec 索引）

> **权威活规格目录**：本仓采用标准 **OpenSpec（`openspec/specs/` + `openspec/changes/`）** 管理桌面内网版活规格与增量变更（由 `tools/intranet-check.py` `I6` 与 `openspec validate --all --strict --no-interactive` 自动强校验）。本文件作为总览索引、v1 边界速查与修订台账，上游基线：`deepseek-ai/deepseek-harness` tag `dsh-v0.2.2-rc.2`（`@deepseek-ai/dsh@0.2.2-rc.2`，MIT）。

## OpenSpec 子域活规格导航（`openspec/specs/`）

| 能力域 | 权威规格文件 | 覆盖范围 |
| --- | --- | --- |
| 内网配置与零账号启动 | [openspec/specs/intranet-onboarding/spec.md](../../openspec/specs/intranet-onboarding/spec.md) | 双模内网欢迎页（零默认预填）、5 要素直连管理与测活、`Authorization` 原样透传与保留原生模型配置（`#2`） |
| 断网裁剪与零外连防线 | [openspec/specs/airgap-pruning/spec.md](../../openspec/specs/airgap-pruning/spec.md) | 真删 DeepSeek 官方模型与账号界面、日志上报/遥测/反馈、公网搜索（仅留 `fetchProvider: http`）、自动/强制更新、公网可选束与自动化外连断言测试（`#3`–`#6`） |
| 本地回环桥与单向拉取 | [openspec/specs/local-cloud-bridge/spec.md](../../openspec/specs/local-cloud-bridge/spec.md) | `127.0.0.1:18935` 本地回环桥、单向主动拉取「渝电小信 Web 底座」共享模型池与开放能力（OCR/语音/文档转换/知识库）及离线 Fail-Loud `503` 降级 |
| Windows 打包与维护文档 | [openspec/specs/desktop-packaging/spec.md](../../openspec/specs/desktop-packaging/spec.md) | GitHub Actions Windows 未签名安装包构建、青衡品牌双主题、开箱即用 `4+1` 预设 / 9 项离线技能 / 净化插件矩阵、零密文红线与维护手册（`#7`） |
| 离线插件生态与受保护核心 | [openspec/specs/plugin-ecosystem/spec.md](../../openspec/specs/plugin-ecosystem/spec.md) | 保留 `plugin-manager` 与全部 `PROTECTED_PLUGINS`、双源桌面工具箱、纯本机 `.dsh-meow/memory.db` 个人记忆与离线业务插件（如审计插件）装载保活（`#1`） |

## 一、产品目标与边界

1. **核心目标**：基于上游源码维护可持续跟进上游的企业内网桌面版，产出可在完全断网或仅通内网环境下直接启动、仅连接内网模型、零公网外连请求的 Windows 安装包。
2. **三仓协作边界**：本仓只负责 DSH 桌面宿主本身；多用户内网 Web 平台由 `500234xx/dsh-web-intranet` 维护；垂直业务场景（如项目全过程智能审计）由 `500234xx/dsh-audit-plugin` 等独立仓库维护，通过本仓保留的原生插件管理器离线安装。

## 二、v1 彻底删除范围（从代码、运行时清单与安装包同步移除）

| 类别 | 对应 Issue | 删除项与要求 |
| --- | --- | --- |
| 欢迎页 DeepSeek 内容与账号启动依赖 | `#2` | 保留欢迎页框架并改造为内网配置页；删除其中的 DeepSeek 登录与官方 API Key 入口；解除桌面启动与欢迎页对 `deepseek-account` 的强依赖（如 `apps/desktop/src/welcome-backend.ts`） |
| DeepSeek 官方模型与账号界面 | `#3` | 删除 `llm-deepseek`、`llm-deepseek-account`、`deepseek-llm-api-extensions`、`deepseek-account`、`ui-settings-account`、`ui-account-notifications` |
| 上报、遥测与消息反馈 | `#4` | 删除 `session-log-deepseek`、`plugin-package-inventory-deepseek`、`session-telemetry-otel`（默认发往 `dsh-otel-collector.deepseeksvc.com`）、`desktop-product-telemetry`、`product-analytics`、`message-feedback`、`ui-message-feedback`，以及 Electron 壳内的崩溃与操作报告；配套自动化外连断言测试 |
| 公网搜索 | `#5` | 删除 `web-search-deepseek`、`web-deepseek-api`；`web` 配置条目仅保留 `fetchProvider: http` |
| 自动更新与强制更新 | `#6` | 移除 `electron-updater` 依赖、更新检查逻辑与强制更新策略，界面不再出现更新提示 |

## 三、内网配置页规格（由欢迎页改造，对应 Issue `#2`）

1. **零预置与零默认预填**：代码与安装包不预置任何内网模型名、API 地址或 Key，首次打开全部输入框默认留空。
2. **极简三输入框**：页面默认提供三个留空输入框——**模型名**、**API 地址**（示例 `http://<ip>:19000/lmp-cloud-ias-server/api/llm`，标准模式下由 DSH 自动拼接 `/chat/completions`，也可展开高级五要素切为精确完整路径）与 **Key**。
3. **Authorization 头原样透传**：用户填入的 Key 即 `Authorization` 请求头的完整值（是否携带 `Bearer ` 由用户自行填写），写入 provider 的 `headers.Authorization` 原样发出且覆盖默认 `Bearer` 拼装，程序不自动追加前缀。
4. **写入与落盘行为**：保存后写入自定义 provider `intranet`（`api: openai-completions`，默认 `contextWindow: 128000`、`maxTokens: 16384`，配合 `compaction-basic` 按窗口比例计算的 `headroomRatio = 0.08` 封顶 `65536` 避免中小窗口反复双压缩，配置页不展示这两项但设置页可改），并将其设为默认模型（`agent-default-model`），随后进入主界面；后续在设置页可继续修改；Key 仅保存在用户本机 DSH 配置或原生 `credentials` 中，绝不入库。
5. **展示触发条件**：当且仅当内网 provider 未配齐（模型名、API 地址、Key 任一为空）时展示内网配置页；不再检查 DeepSeek 登录态或 `apiKeyEnv`。
6. **预确认与减法**：预确认网页端欢迎提示（`ui-settings-general.welcomeNoticeVersion`）并关闭上游凭据引导（`ui-settings-models.credentialOnboarding: false`）；不再依赖外部 `@dsh-audit/llm-endpoint-provider`。

## 四、预留与非目标（v1）

1. **预留能力**：保留原生插件管理器与所有 `PROTECTED_PLUGINS`，支持通过本地包或离线 `.tgz` 安装外部插件（如 `dsh-audit-plugin`）；具体安装步骤在 [README.md](README.md) 说明。
2. **v1 明确不做与增替边界（对齐 [ADR 0001](adr/0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md)）**：不做网页版内网改造（归 `dsh-web-intranet`）；不做代码签名（产未签名 Windows 安装包）；`ui-brand-official` 由 `xiaoxin-desktop` 停用并替换为「渝电小信」品牌标识；`office-kit` 默认可由预装净化包 `dsh-univer-office` 替换（保留开关切回）；完整保留 `harness-dev-context`、`client-hmr`、`ui-sidebar-browser`、`session-title-llm`、`mcp-manager`、`skill-office` 等原生极客能力；不额外增加审批流、多租户或复杂治理功能。

## 五、v1 验收标准（对齐 Issue `#1` 第 3 节）

1. GitHub Actions Windows runner 可构建未签名 Windows 安装包并上传为可下载 artifact（Issue `#7`）。
2. 首次启动进入内网配置页（默认直连内网模型页签与可选连接渝电小信 Web 底座页签，无 DeepSeek 登录与官方 Key 入口），填完进入主界面；再次启动直进主界面；设置页可修改全部 5 要素及单点服务（Issue `#2`）。
3. 断网或仅通内网环境下正常启动，不报致命错误（Issue `#2`–`#6`）。
4. 使用本地模拟服务和假 Key 实测聊天：请求发往 `<API 地址>/chat/completions`（或精确路径），`Authorization` 头与用户输入字节级一致（填 `Bearer x` 发 `Bearer x`，填 `x` 发 `x`）（Issue `#2`）。
5. 所有待删插件（含 `ui-settings-web-search`）既不存在于打包产物也不存在于运行时清单，对应账号/反馈/公网搜索/更新 UI 全部不出现（Issue `#3`–`#6`）。
6. 运行时不向 `deepseeksvc.com`、`deepseek.com`、OTel 收集器或更新服务器发请求，且具备可自动运行的外连断言测试（Issue `#4`–`#6`）。
7. 受影响范围的上游现有测试全部通过（或给出明确说明），所有新增行为具备 TDD 单元测试与 Cordis 严格代理冒烟。
8. 仓库内零 Key、Token、内网真实 IP 与个人本机绝对路径残留（`tools/intranet-check.py` `I1`–`I7`）。
9. [README.md](README.md) 完整记录改动文件清单、合并上游流程、模型与 `Authorization` 配置、外部审计插件安装及安装包构建方式（Issue `#7`）。

## 修订记录

| 日期 | 变更摘要 | 关联 Issue |
| --- | --- | --- |
| 2026-12-14 | 初始化内网桌面版规范体系，按 Issue `#1`–`#7` 收敛 v1 行为规格基线 | `#1`–`#7` |
| 2026-12-14 | 完成 `xiaoxin-desktop-geek-v1`（ADR 0001）全栈实现：公网模块物理裁剪、本地 `127.0.0.1:18935` 双用途回环桥、5 要素内网直连与可选单向 Web 底座同步、4+1 通用预设与 9 项离线技能、本机记忆库、双源工具箱、青衡品牌、Windows 未签名 CI 与开发后三道防线规范（`I1`–`I7`） | `#1`–`#7` |
| 2026-12-15 | 归档 `2026-12-15-xiaoxin-desktop-geek-v1` 至 `openspec/changes/archive/`，将 5 大能力域增量（含新增 `local-cloud-bridge` 与直连内网模型零默认预填）合入 `openspec/specs/`，并通过 GitHub Actions `windows-latest` 未签名 `.exe` 打包与打包运行时冒烟 | `#1`–`#7` |
| 2026-12-15 | 全面替换应用/托盘图标与 Windows NSIS 安装/卸载页视觉、青衡配色及 8 国安装器文案；补齐旧版桌面/Web Profile 启动自动注入 `@deepseek-ai/dsh-intranet-desktop` 与失效官方默认模型（含 `reasoningEffort`）清理；应用内主页标题与徽章收敛为「渝电小信 桌面极客版」 | `#1`–`#7` |
| 2026-12-15 | 归档 `2026-12-15-xiaoxin-desktop-web-parity-v2`：构建期自动拉取/净化并内置 13 精选社区插件 + 2 官方扩展进单 `.exe` 与首启幂等播种；注册左侧栏顶级「工具箱」工作台；对接真实 Web 底座 `/services/platform/api/open/v1/*` 双路径协商、`/catalog` + `/directory/{presets,skills}` 与一键回环 MCP 挂载；随包分发零依赖 `dsh-open.py` CLI；将 `compaction-basic` 余量改为按窗口比例计算（`headroomRatio = 0.08` 封顶 64K）并将直连模型默认值收敛为 `128K / 16K` 根治反复双压缩死循环 | `#1`–`#7` |
