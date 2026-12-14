# AGENTS.md — DSH 企业内网桌面版开发总纲（500234xx/dsh-intranet）

本文件是 `500234xx/dsh-intranet` 的内网开发常驻指令主页，与根目录上游 [AGENTS.md](../../AGENTS.md)（`CLAUDE.md` 符号链接）叠加生效。涉及上游框架编码规范、Cordis 生命周期、TypeScript 类型安全、防御模式与测试体系时遵守根目录 [AGENTS.md](../../AGENTS.md)；涉及内网裁剪范围、零公网外连红线、交付审查与上游同步策略时以本目录规范为最高准绳。

## 6 条内网核心不变式

1. **先对齐、先落档、后写码（OpenSpec 驱动、同域单一主力体系）**：中大型需求与边界调整遵循 **「上游 OpenSpec（`openspec/specs/` + `openspec/changes/`）+ 下游 Matt Pocock / DSH 仓内技能 + 仓内门禁」** 双层框架；同域只保留一套主力方法论（严禁叠装 Superpowers 等重复 TDD/Debug/Review 插件框架导致规则打架）；边界不清先追问对齐并给推荐项，通过 `/openspec-propose` 生成提案后再编码，验收后 `/openspec-archive-change` 合入 `openspec/specs/` 并同步 [spec.md](spec.md) 修订记录与 [README.md](README.md) 改动账本（重大不可逆取舍记入 [adr/README.md](adr/README.md)）。
2. **源头直删禁假藏，改动收敛利合并**：不适用于断网内网的模块（DeepSeek 官方账号/模型、遥测/日志上报/消息反馈、公网搜索、自动/强制更新）必须从代码与打包产物中彻底移除，严禁仅靠默认配置隐藏；同时将内网改动尽量集中在少数入口与清晰模块，保护上游 `PROTECTED_PLUGINS`，降低后续合并上游 `deepseek-ai/deepseek-harness` 的冲突成本（细则见 [engineering.md](engineering.md)）。
3. **零公网外连与零密文安全红线**：内网版在完全断网或仅通内网环境下必须可正常启动运行，严禁向 `deepseek.com`、`deepseeksvc.com`、OTel 收集器或公网更新服务器发请求；每次涉及外连面或打包面改动必须由自动化外连断言测试把关；仓库内严禁提交任何 API Key、Token、账号口令、内网真实 IP 或个人本机绝对路径（`tools/intranet-check.py` 硬拦截）。
4. **纯桌面宿主边界与三仓统一语义层**：本仓只维护 DSH 内网桌面宿主与通用离线体验，严禁混入垂直业务场景代码（如审计场景由独立仓 `dsh-audit-plugin` 维护，通过保留的原生插件管理器离线安装）；术语、目录约定与文档体验尽量与内网 Web 底座（`dsh-web-intranet`）及双端业务插件保持一致语义，不自造割裂概念。
5. **复用优先、Fail-Loud 与克制复杂度**：优先复用上游原生能力（如 `llm-pi-ai`、`credentials`、原生插件管理器、locale 字典）和成熟依赖，严禁静默吞错、硬编码假兜底或编造配置；需求未要求时不自行叠加审批流、多租户、复杂安全治理或过度封装；前端新增文案统一进入 locale 字典（通过 `verify-client-ui-i18n`）。
6. **实测留痕与未验证边界诚实声明**：所有新增与改造行为均按 TDD 补齐自动化测试；交付汇报必须贴出真实命令的原始输出（内网卫生门禁 `I1`–`I7` + OpenSpec 强校验 + 受影响的上游构建/单测/lint），并单列「未验证边界」（例如未在 Windows 物理机安装实测、未在真实断网内网或真内网模型实测），严禁拿单元测试冒充安装包或真机验收（细则见 [review.md](review.md)）。

## 开发后强制自动收尾三道防线（零新增插件）

凡完成功能实现或缺陷修复，在向用户汇报“已完成”前必须按顺序自动走完以下三道防线，将第一轮运行时与交互试错消化在 Agent 内部，无需等待用户手动催促：

1. **防线一 · 仓内静态与运行时硬门禁（拦死 ~70% 低级运行时崩溃）**：必须跑通 `python3 tools/intranet-check.py --strict`（含 `I1`–`I7`：敏感信息/链接/上游文档兼容/OpenSpec 强校验 + `I7` Cordis `inject` 完整性、`.mjs` 语法与内网包 ESM 加载冒烟）以及 `pnpm run lint`（oxlint 类型感知 `no-undef` / TDZ / Hooks / Unsafe 拦截）、`pnpm run verify-cordis-config`、`pnpm run verify-client-ui-i18n` 与聚焦 `vitest`（含 Cordis 严格代理 `inject` 冒烟单测）。
2. **防线二 · 纯净构建与产物隔离（杜绝 ~10% 半新半旧产物带入验收）**：涉及源码、构建配置或预装插件改动时，必须执行最新源码的 `pnpm run build:artifacts` 与 `pnpm run build:check`；预装离线插件统一经 `prepare-intranet-plugins.mjs` 先清空目标 staged 目录再重建显式清单；联调前确保重启到最新构建的 Host/客户端进程，严禁沿用旧产物或陈旧长驻进程。
3. **防线三 · 强制自动触发已有收尾能力（消化剩余 ~20% 界面空渲染、漏删与联调缺陷）**：
   - **独立只读盲审**：凡单次改动 `>= 3` 个文件或新增功能，汇报前自动派发**独立只读子智能体**，按 `dsh-code-review` / Matt Pocock `code-review` 对 `git diff` 逐项审查 [review.md](review.md) 六维洁净度清单；所有「必须改」项全部修复并复跑门禁后方可交付。
   - **动作级真栈点测与诚实台账**：凡改动用户可见 UI 或 Host HTTP/RPC 接口，在可起栈的本地环境中必须启动真实服务并由浏览器子智能体实际点通核心增删改、探测与报错路径（硬要求 `0 console error` 且 `0 4xx/5xx`）；凡受物理环境阻断（如 Linux 云端无法实跑 Windows `.exe` 或无真实内网网关）的项，必须在交付报告与 [README.md](README.md) 的「未验证边界台账」逐条如实声明。

## 三仓规范分工与不适用清单

- **适用本仓（`dsh-intranet`）**：本目录全部规范（[engineering.md](engineering.md)、[review.md](review.md)、[spec.md](spec.md)） + `openspec/` 活规格体系（[openspec/config.yaml](../../openspec/config.yaml)） + 上游 [AGENTS.md](../../AGENTS.md) 中的代码/类型/Cordis/UI/i18n/防御模式与单测规范 + `docs/AGENTS.md` 中的单物理行段落与链接检查规则。
- **不直接套用 `dsh-web-intranet` 专属规则**：JupyterHub 多租户 `/user/<username>/` 子路径、ISC_SSO、PostgreSQL/Alembic、五子栈 Docker 集群、`/ops` 运营台、ADR 0006 Web 退役清单，以及“禁止修改上游源码（零 `node_modules` 手术）”约束（本仓本身即上游源码下游分支）。
- **不直接套用 `dsh-audit-plugin` 专属规则**：审计公共素材微后端 `service/app.py`、`X-DSH-User/Source` 网关头、审计 10 工具防幻觉回执机、同源 `.docx` 手册生成。
- **不直接套用上游公网发行专属流程**：DeepSeek 官方账号/遥测/公网更新源发布、EV 证书签名与公证上传流水线（v1 为未签名 Windows 安装包）、上游内部 PR 审批权重机器人。

## 常用构建与验证命令

- **内网合规、OpenSpec 与 `I7` 运行时强校验（随时可跑）**：`python3 tools/intranet-check.py --strict`
- **独立 OpenSpec CLI 强校验**：`openspec validate --all --strict --no-interactive`（归档校验加 `--archived`）
- **构建产物与类型校验（需 Node >= 24.9、`pnpm@11.28.5`）**：`pnpm run build:artifacts`、`pnpm run build:check`、`pnpm run typecheck`
- **代码规范与聚焦单元测试**：`pnpm run lint`、`pnpm exec vitest run <affected-spec-files>`
- **文档与配置静态门禁**：`pnpm run test:docs`、`pnpm run verify-cordis-config`、`pnpm run verify-client-ui-i18n`
- **Windows 未签名安装包本地构建（Windows x64 环境）**：`pnpm run package:desktop:win:x64:unsigned`（详见 [apps/desktop/packaging/README.zh.md](../../apps/desktop/packaging/README.zh.md)）

## 唯一事实文档索引

- [../../openspec/config.yaml](../../openspec/config.yaml) / `openspec/specs/*/spec.md` — 上游 OpenSpec 护栏配置与 4 大桌面能力域权威活规格（变更工作包归 `openspec/changes/`）
- [spec.md](spec.md) — 内网桌面版规格总览索引、v1 边界摘要与修订台账（对齐 GitHub Issue `#1`–`#7`）
- [README.md](README.md) — 内网桌面版总览、改动文件账本、合并上游步骤、模型配置、离线插件安装与未验证边界台账
- [engineering.md](engineering.md) — 工程准则、改动收敛红线、受保护插件与上游合并维护策略
- [review.md](review.md) — PR 与交付审查约定、开发后自动收尾门槛、六维代码洁净度清单与未验证边界模板
- [adr/README.md](adr/README.md) — 内网不可逆架构决策记录（ADR）索引与写作格式
- [../../AGENTS.md](../../AGENTS.md) / [../../docs/architecture.md](../../docs/architecture.md) / [../../docs/defensive-patterns/README.md](../../docs/defensive-patterns/README.md) — 上游 DeepSeek Harness 源码架构、编码规范与防御模式
