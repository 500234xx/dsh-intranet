# 「渝电小信 · 桌面极客版」企业内网桌面版维护手册（docs/intranet）

本手册是 `500234xx/dsh-intranet`（「渝电小信 · 桌面极客版」，面向 Windows 断网/企业内网环境的极客桌面工作台）的唯一维护总入口，服务于内网研发、上游同步、外部离线业务插件集成与 Windows 未签名安装包构建。权威行为规格见 [spec.md](spec.md) 与 `openspec/specs/`，核心决策见 [ADR 0001](adr/0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md)，研发红线见 [AGENTS.md](AGENTS.md) 与 [engineering.md](engineering.md)，交付审查见 [review.md](review.md)。

## 一、仓库基线与三仓协作全景

- **当前上游基线**：`deepseek-ai/deepseek-harness` tag `dsh-v0.2.2-rc.2`（`@deepseek-ai/dsh@0.2.2-rc.2`，MIT），运行基线为 Node `>= 24.9` 与 `pnpm@11.28.5`。
- **本仓（`500234xx/dsh-intranet`）**：「渝电小信 · 桌面极客版」源码仓，100% 保留桌面原生极客能力（本地命令行/终端、内置受控浏览器、CUA、PTC、子代理、定时任务、Worktree、原生 `Settings -> Models` 与原生插件管理器），物理裁剪全部公网外连模块，通过独立包 `packages/intranet/xiaoxin-desktop/` 承载全部内网增量特性。
- **Web 平台底座仓（`500234xx/dsh-web-intranet`）**：「渝电小信」多用户 Web 平台底座；两仓严格遵循 **单向云端拉取原则（ADR 0001）**：桌面端可在用户自愿配置底座地址与 `ak-*` 密钥后单向出站拉取共享模型池、开放能力（OCR / 语音 / 文档转换 / 知识库）与工具箱目录，Web 底座完全零改动、零反向感知桌面端。
- **审计业务插件仓（`500234xx/dsh-audit-plugin`）**：「项目全过程智能审计」双端同源业务仓，桌面端以独立离线 `.tgz` 包（`@dsh-audit/desktop-plugin`）形式按需安装于本仓产出的桌面客户端，源码与业务术语绝不混入本仓。

## 二、内网改动文件账本

> 凡对上游文件或新增内网文件做实质改动，均须在同一提交更新本表，便于日后合并上游时精准核对冲突面。

| 路径 | 变更类型 | 目的与关联 Issue |
| --- | --- | --- |
| `AGENTS.md` | 极小增量（顶部 1 行指引） | 将 Agent 引导至内网总纲 [AGENTS.md](AGENTS.md) 与本手册 |
| `scripts/doc-budgets.manifest.json` | 极小增量 | 将 `AGENTS.md` 词数上限微调为 `2120` 以容纳内网总纲入口指引 |
| `scripts/translation-pairing.manifest.json` | 极小增量 | 将 `docs/intranet/` 加入目录排除，避免纯中文内网文档触发上游双语配对报错 |
| `docs/intranet/**` | 新增目录 | 承载内网桌面版开发规范、总览规格、审查清单、ADR 0001 与本维护手册 |
| `openspec/**` | 新增目录 | 上游 OpenSpec 护栏配置、5 大桌面能力域活规格与已归档变更工作包 |
| `.agents/skills/openspec*` | 新增技能 | 同步 9 项标准 OpenSpec 技能与 `.openspec-target` |
| `tools/intranet-check.py` | 新增脚本 | 零外部依赖的内网仓库卫生、敏感信息、上游文档兼容、OpenSpec（`I6`）与运行时/Cordis `inject` 冒烟（`I7`）快检脚本 |
| `packages/bundle/{base,web-app,headless,sdk-minimal}/*` | 物理裁剪 | 移除官方 DeepSeek 模型/账号、遥测、反馈、公网搜索模块；`web` 收缩为仅 `fetchProvider: http`（Issues `#3`–`#5`） |
| `packages/util/official-bundles/src/bundles.ts`、`apps/cli/package.json` | 物理裁剪 + 挂载 | 将 `liveshare`、`forge-bundle`、`plugin-market-bundle`、`personalized-recommendations` 迁入 `RETIRED_BUNDLES`，并在 `PROFILE_TEMPLATES.web` 尾部追加 `@deepseek-ai/dsh-intranet-desktop` |
| `packages/intranet/xiaoxin-desktop/**` | 新增独立工作区包 | 承载全部内网桌面增量：本地 `127.0.0.1:18935` 双用途回环桥（支持 `/services/platform/api/open/v1/*` 与 `/api/open/v1/*` 双路径自动协商与全能力域/MCP 转发）、5 要素直连（默认 `128K / 16K`）与可选 Web 底座持久化/同步、`/api/xiaoxin-desktop/*` 路由、冷启动幂等默认配置、`4+1` 通用预设与 9 项纯离线 `SKILL.md` 技能、纯标准库零依赖 `bin/dsh-open.py` CLI（含 POSIX/Windows 启动脚本）、纯本机 `.dsh-meow/memory.db` 个人记忆 CRUD、左侧栏顶级「工具箱」工作台（预装 15 插件状态启停、本地技能/MCP/自定义预设/`.tgz` 导入、Web 底座真实目录拉取与一键回环 MCP 挂载）、语音转写与公司知识库工具、青衡品牌与设置面板 |
| `packages/compaction/compaction-basic/{src/*,tests/*,README*.md}`、`docs/config-catalog*.md` | 上游定点增强 | 将自动压缩余量默认从写死 `headroomTokens = 65536` 演进为按窗口比例计算的 `headroomRatio = 0.08`（单模型封顶 `65536`，与 `headroomTokens` 互斥），1M 模型与上游一致，128K/200K/64K/32K 内网模型稳定在 ~79%–80% 触发压缩，消除反复双压缩死循环 |
| `tsconfig.{base,host,client}.json` | 极小增量 | 登记 `@deepseek-ai/dsh-intranet-desktop` 工作区路径与编译引用 |
| `apps/desktop/{package.json,tsdown.config.ts,src/*,renderer/*}`、`apps/desktop-host/*` | 物理裁剪 + 欢迎页/品牌与首启插件播种 | 移除 `electron-updater`、自动更新弹窗、强制更新门禁、DeepSeek Platform 视图、崩溃/操作上报与公网账号体系；改造双模内网欢迎页与「渝电小信」品牌文案；为已有旧版桌面 Profile 自动补齐 `@deepseek-ai/dsh-intranet-desktop` 并清理退役公网束；新增 `seedPrebundledIntranetPlugins()` 幂等同步 13 个净化社区插件至 `$DSH_HOME/profiles/node_modules/` 并首次启用默认插件与 2 个官方可选扩展（Issues `#2`、`#4`、`#6`） |
| `apps/desktop/resources/*`、`apps/desktop/installer/{assets/*,theme.nsh,locales/*.json}`、`apps/desktop/scripts/render-tray-icon.ts` | 品牌与安装页全面替换 | 将应用/快捷方式/托盘图标与 Windows NSIS 安装/卸载页横幅、侧栏、青衡绿按钮配色及 8 国安装器提示文案全部替换为「渝电小信 · 桌面极客版」 |
| `apps/desktop/scripts/{curated-intranet-plugins.json,prepare-intranet-plugins.{mjs,d.mts},desktop-package-environment.mjs,electron-builder-config.mjs,package-target.ts}` | 新增 + 打包解耦 | 新增 13 社区 + 2 官方精选插件清单与 `--fetch --require-all` 构建期拉取/全量净化/全文本（含 `.py` 与脚本）零外连终审脚本；新增 `localWindowsPackageEnvironment` 解除未签名 Windows 打包对公网更新源与强制更新策略的阻塞（Issue `#7`） |
| `.github/workflows/intranet-windows-package.yml` | 新增 CI | 在 `windows-latest` runner 执行门禁校验、全套单测、`prepare-intranet-plugins.mjs --fetch --require-all` 净化装配及未签名 Windows x64 安装包构建并上传 Artifact（Issue `#7`） |
| `apps/desktop/tests/{intranet-egress,prepare-intranet-plugins,project-manager,welcome-*}.spec.ts` | 新增/更新测试 | 静态零公网外连断言、Windows 未签名构建配置 dry-run 断言、离线插件净化与 `.py` 外连拦截、首启插件播种幂等与用户停用保护及双模内网欢迎页全套回归 |
| `docs/event-producer-consumer.{md,zh.md}`、`apps/desktop/{README,packaging/README,tests/README,windows-signing/README}.{md,zh.md}`、`.agents/notes/implemented/testing/2026-09-*`、`scripts/gen-doc-graphs.ts`、`scripts/no-unknown-casts.baseline.json` | 同步清理 | 移除已物理裁剪更新器/账号文件的失效相对链接、文档引用与历史基线条目，保持上游 `test:docs` 全绿 |

## 三、5 要素内网模型直连与原样 Authorization 配置指南

1. **零预填敏感与默认值**：源码与安装包内不预填任何内网模型名、内网服务器 IP、内网网关 URL 或密钥，所有输入框默认留空；首次启动未检测到已配置内网路由或原生 `llm-pi-ai` 密钥时，将自动弹出双模「渝电小信内网欢迎页」。
2. **默认三框快速接入（Tab 1「直连内网模型」）**：
   - **模型名称**：默认留空，按单位实际内网模型 ID 填写；
   - **API 地址**：填写以 `http://` 或 `https://` 开头的内网网关地址；
   - **Key**：默认采用 **原样写入 `Authorization` 请求头（`verbatim`）**——网关要求裸 Token 就直接填 `<token>`，要求 Bearer 就填 `Bearer <token>`，客户端绝不擅自增删 `Bearer ` 前缀；无鉴权可留空。
3. **展开 5 要素高级抽屉（或在「设置 → 内网模型与服务」精细管理）**：
   - **接口协议**：支持 `OpenAI Chat Completions` 与 `Anthropic Messages`；
   - **路径模式**：支持 **标准 Base URL**（自动追加 `/chat/completions` 或 `/v1/messages`）与 **精确完整路径（`exact`）**（按填写 URL 原样转发，适配内网非标准反向代理路径）；
   - **四类鉴权模式**：`verbatim`（原样 `Authorization`）、`bearer`（自动补全 `Bearer `）、`custom-header`（自定义请求头，如 `TSAK-Authorization`）、`none`（无鉴权）；
   - **附加请求体（`extraBody`）**：支持输入合法 JSON 对象（如 `{"enable_thinking": false}`），由本地回环桥浅合并入上游请求体。
   - **合理默认上下文与动态压缩余量**：新增直连节点默认 `contextWindow = 128,000`、`maxTokens = 16,384`，配合 `compaction-basic` 默认 `headroomRatio = 0.08`（单模型封顶 `65,536` tokens），128K/200K/64K/32K 模型均在 ~79%–80% 自动触发压缩，彻底杜绝反复双压缩死循环。
4. **本地回环桥与原生模型并存**：所有直连节点经本机 `127.0.0.1:18935`（支持 `DSH_OPEN_LOOPBACK_PORT` 覆写，端口冲突时自动回退随机本地端口并导出真实 `DSH_OPEN_API_URL`）代理转发，并自动同步至 `llm-pi-ai` 供原生模型选择器使用；同时完整保留原生「设置 → 模型」，互不覆盖。
5. **一键直探测活**：点击「测活（`max_tokens=1`）」将携带真实鉴权与 `extraBody` 向目标地址发送最小请求，直接返回状态码、延迟与错误原文，不做静默兜底。

## 四、可选单向连接「渝电小信 Web 底座」指南

1. 桌面端可在 **100% 纯离线断网** 状态下独立运行；若单位已部署「渝电小信 Web 底座（`dsh-web-intranet`）」，可在欢迎页 Tab 2 或「设置 → 内网模型与服务」中可选开启连接。
2. 填写 Web 底座地址（支持根地址 `http://<内网底座地址>:8000` 或显式 `/services/platform`，自动双路径协商 `/services/platform/api/open/v1/*` 与 `/api/open/v1/*`）与在 Web 端「个人设置 → 开放访问密钥」生成的 `ak-*` 密钥，点击「测试连接」或「立即同步共享模型池」。
3. 同步完成后，Web 底座提供的逻辑档位（如 `dsh-fast`、`dsh-default`）将作为独立提供商 `xiaoxin-cloud` 挂载至模型选择器，**不会覆盖或删除用户自建的本机直连模型**；在左侧栏「工具箱 → Web 底座目录」可实时拉取授权开放服务、数字员工与技能目录，并一键将支持 MCP 的底座服务挂载为本机 `streamable-http` MCP（经 `127.0.0.1:<port>/api/open/v1/<id>/mcp` 自动鉴权，零明文密钥落盘）；本地子进程同时内置零依赖 `dsh-open` CLI（`$DSH_HOME/bin/dsh-open.py` / `dsh-open.cmd`），未配置的能力一律 Fail-Loud 返回明确中文 JSON 的 HTTP `503`。

## 五、如何安装外部离线插件与 `dsh-audit-plugin` 联调

1. 本仓完整保留上游原生 `plugin-manager`、`PROTECTED_PLUGINS` 与左侧栏顶级「工具箱」，不将垂直业务源码混入桌面底座。
2. 安装 `dsh-audit-plugin` 产出的独立包时，区分两种运行形态：
   - **纯离线 Windows 全量包（`@dsh-audit/desktop-plugin`）**：在独立仓 `500234xx/dsh-audit-plugin` 的 Windows x64 构建机按 `desktop/BUILD-WINDOWS.ps1` 与 `desktop/OFFLINE-PAYLOAD.md` 装配含 Windows 原生运行时（LibreOffice / JRE 17 + `ofdrw-renderer.jar` / 7-Zip / `sharp` & `@napi-rs/canvas` 原生二进制）的 `dsh-audit-desktop-plugin.tgz`，在左侧栏 **「工具箱 → 离线插件包（.tgz）」** 或原生插件管理器离线导入；
   - **轻量混合模式（Web 发布包 `dsh-web-audit-*.tgz`）**：若本机具备 npm 依赖源且已连接 Web 底座，审计插件内的 `open-ocr.ts` 会自动读取桌面 Host 注入的 `DSH_OPEN_API_URL=http://127.0.0.1:<port>/api/open/v1`，免密钥复用本地回环桥完成扫描件 OCR 与文档转换。
3. 升级桌面客户端本体时不会清理用户 `$DSH_HOME` 中的会话记录、`xiaoxin-desktop.json`、`.dsh-meow/memory.db`、自定义技能/预设及已安装外部插件；预装精选插件按 manifest 同步戳增量刷新净化文件并严格尊重 `.xiaoxin-seeded-plugins.json` 中记录的用户停用选择。

## 六、如何合并上游版本

1. 配置只读上游远端（首次）：

```sh
git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git
git fetch upstream --tags
```

2. 创建独立升级分支并合并目标发布 tag（示例 `dsh-v0.2.x`）：

```sh
git checkout -b chore/merge-upstream-dsh-v0.2.x master
git merge dsh-v0.2.x
```

3. 对照第二节「内网改动文件账本」逐项核对冲突，确认被物理裁剪的 DeepSeek 官方模型/账号、遥测、公网搜索与自动更新未被上游重新带回。
4. 运行内网门禁与回归测试（`python3 tools/intranet-check.py --strict`、`pnpm run build:artifacts && pnpm run build:check`、`pnpm run verify-cordis-config`、`pnpm run verify-client-ui-i18n`、`pnpm exec vitest run apps/desktop/tests/intranet-egress.spec.ts apps/desktop/tests/prepare-intranet-plugins.spec.ts apps/desktop/tests/project-manager.spec.ts packages/compaction/compaction-basic/tests/ packages/intranet/xiaoxin-desktop/tests/`），全部通过后更新本手册基线 tag 并提交 PR。

## 七、Windows 未签名安装包构建与 GitHub Actions CI

- **本地 Windows x64 构建前提**：Windows x64 环境、Node `>= 24.9`、`pnpm@11.28.5` 及 [apps/desktop/packaging/README.zh.md](../../apps/desktop/packaging/README.zh.md) 列出的工具链；**无需 `.env.windows`、代码签名证书或公网更新配置**。
- **预装 13 个精选净化社区插件 + 2 个官方可选扩展**：

```sh
# 联网构建机 / GitHub Actions CI 自动拉取并净化全部 13 个精选社区插件：
node apps/desktop/scripts/prepare-intranet-plugins.mjs --fetch --require-all --out apps/desktop/.desktop-build/intranet-plugins
# 纯离线构建机从黄金插件包目录装配：
node apps/desktop/scripts/prepare-intranet-plugins.mjs --source <离线插件目录> --out apps/desktop/.desktop-build/intranet-plugins
# 如需禁用 dsh-univer-office，追加 --disable-univer-office 或设 DSH_INTRANET_ENABLE_UNIVER_OFFICE=0
```

- **一键构建未签名 Windows x64 安装包**（自动输出 `渝电小信` 品牌单文件 `xiaoxin-desktop-<version>-win-x64-unsigned.exe`）：

```sh
pnpm install --frozen-lockfile
pnpm run package:desktop:win:x64:unsigned
```

- **GitHub Actions 自动构建**：推送 `main` / `master` / `v*` 标签或手动触发 `.github/workflows/intranet-windows-package.yml`（`windows-latest` runner），自动运行 `intranet-check.py --strict`、全套单测、`prepare-intranet-plugins.mjs --fetch --require-all` 与未签名 Windows x64 NSIS 打包并上传 Artifact `xiaoxin-desktop-win-x64-unsigned`（含 `.exe` 与 `intranet-plugins-manifest.json`）。

## 八、未验证边界台账（Honest Unverified Ledger）

> 凡未在真实目标环境实测的项目一律如实登记于此；严禁以静态检查或单测替代真机验收。

| 编号 | 待验证项 | 当前状态 | 真实闭环条件 |
| --- | --- | --- | --- |
| U1 | 本机 Linux 开发环境 Node 24.24.0 下的构建（`build:artifacts` + `build:check`）、`oxlint`（0 错误）、`verify-export-jsdoc` / `verify-client-ui-i18n` / `verify-no-unknown-casts` / `verify-cordis-config` / `gen-config-catalog`、`intranet-check.py --strict`（I1–I7）、18 组 247 项单测、实拉 13 社区插件（80 包净化 0 违规）及本机真实 Chrome 浅/深双主题动作走查（左侧栏顶级「工具箱」15 插件启停、6 页签、9 项技能、SSE MCP、0 console error / 0 4xx/5xx） | 已在 Linux x64（Node `v24.24.0` + `pnpm@11.28.5` + Google Chrome）实跑通过 | 每次提交或上游合并后在 CI 中持续回归 |
| U2 | Windows x64 真实 `windows-latest` Runner 完整 NSIS 单 `.exe` 打包（含 13 个真实净化社区插件 + 2 个官方扩展）、断网物理机安装、双模欢迎页交互、15 插件联合加载与原生托盘/终端/受控浏览器运行 | `windows-latest` CI 打包与打包运行时冒烟将随本次推送自动验证；真实 Windows x64 断网物理机安装、全插件联合渲染及 `dsh-open.cmd` 终端实跑尚未在物理机闭环 | 在真实 Windows x64 断网/内网物理机安装最新版 `xiaoxin-desktop-0.2.2-rc.2-win-x64-unsigned.exe` 完成首启播种、15 插件联动与多轮上下文压缩走查 |
| U3 | 真实单位内网大模型网关（含非标准 `exact` 路径、原样 `Authorization`、`TSAK-Authorization`、`extraBody` 与长对话压缩）、真实「渝电小信 Web 底座」`/services/platform/api/open/v1/*` 单向拉取与一键 MCP 挂载，以及 Windows 离线版 `@dsh-audit/desktop-plugin` 真包实机联调 | 未实测（当前使用本机 `127.0.0.1` 模拟 Web 底座/模型上游完成集成单元测试） | 在企业内网实机连通真实内网大模型与 Web 底座，并安装由 Windows 构建机按 `dsh-audit-plugin/desktop/BUILD-WINDOWS.ps1` 产出的完整离线审计 `.tgz` 完成端到端走查 |
