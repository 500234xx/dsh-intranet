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
| `packages/intranet/xiaoxin-desktop/**` | 新增独立工作区包 | 承载全部内网桌面增量：本地 `127.0.0.1:18935` 双用途回环桥、5 要素直连与可选 Web 底座持久化/同步、`/api/xiaoxin-desktop/*` 路由、冷启动幂等默认配置、`4+1` 通用预设与 9 项纯离线 `SKILL.md` 技能、纯本机 `.dsh-meow/memory.db` 个人记忆 CRUD、双源桌面工具箱、语音转写与公司知识库工具、青衡品牌与「内网模型与服务 / 桌面工具箱 / 个人记忆」设置面板 |
| `tsconfig.{base,host,client}.json` | 极小增量 | 登记 `@deepseek-ai/dsh-intranet-desktop` 工作区路径与编译引用 |
| `apps/desktop/{package.json,tsdown.config.ts,src/*,renderer/*}`、`apps/desktop-host/*` | 物理裁剪 + 欢迎页/品牌与旧 Profile 自动升级 | 移除 `electron-updater`、自动更新弹窗、强制更新门禁、DeepSeek Platform 视图、崩溃/操作上报与公网账号体系；改造双模内网欢迎页与「渝电小信」品牌文案；为已有旧版桌面 Profile 自动补齐 `@deepseek-ai/dsh-intranet-desktop` 并清理退役公网束（Issues `#2`、`#4`、`#6`） |
| `apps/desktop/resources/*`、`apps/desktop/installer/{assets/*,theme.nsh,locales/*.json}`、`apps/desktop/scripts/render-tray-icon.ts` | 品牌与安装页全面替换 | 将应用/快捷方式/托盘图标与 Windows NSIS 安装/卸载页横幅、侧栏、青衡绿按钮配色及 8 国安装器提示文案全部替换为「渝电小信 · 桌面极客版」 |
| `apps/desktop/scripts/{prepare-intranet-plugins.mjs,desktop-package-environment.mjs,electron-builder-config.mjs,package-target.ts}` | 新增 + 打包解耦 | 新增离线预装插件装配与零外连净化脚本；新增 `localWindowsPackageEnvironment` 解除未签名 Windows 打包对公网更新源与强制更新策略的阻塞，支持可选预置插件打包（Issue `#7`） |
| `.github/workflows/intranet-windows-package.yml` | 新增 CI | 在 `windows-latest` runner 执行门禁校验与未签名 Windows x64 安装包构建并上传 Artifact（Issue `#7`） |
| `apps/desktop/tests/{intranet-egress,prepare-intranet-plugins,welcome-*}.spec.ts` | 新增/更新测试 | 静态零公网外连断言、Windows 未签名构建配置 dry-run 断言、离线插件净化测试与双模内网欢迎页全套回归 |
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
4. **本地回环桥与原生模型并存**：所有直连节点经本机 `127.0.0.1:18935`（支持 `DSH_OPEN_LOOPBACK_PORT` 覆写，端口冲突时自动回退随机本地端口并导出真实 `DSH_OPEN_API_URL`）代理转发，并自动同步至 `llm-pi-ai` 供原生模型选择器使用；同时完整保留原生「设置 → 模型」，互不覆盖。
5. **一键直探测活**：点击「测活（`max_tokens=1`）」将携带真实鉴权与 `extraBody` 向目标地址发送最小请求，直接返回状态码、延迟与错误原文，不做静默兜底。

## 四、可选单向连接「渝电小信 Web 底座」指南

1. 桌面端可在 **100% 纯离线断网** 状态下独立运行；若单位已部署「渝电小信 Web 底座（`dsh-web-intranet`）」，可在欢迎页 Tab 2 或「设置 → 内网模型与服务」中可选开启连接。
2. 填写 Web 底座地址（如 `http://<内网底座地址>:8000`）与在 Web 端「个人设置 → 开放访问密钥」生成的 `ak-*` 密钥，点击「测试连接」或「立即同步共享模型池」。
3. 同步完成后，Web 底座提供的逻辑档位（如 `dsh-fast`、`dsh-default`）将作为独立提供商 `xiaoxin-cloud` 挂载至模型选择器，**不会覆盖或删除用户自建的本机直连模型**；本地 `127.0.0.1:18935/api/open/v1/*` 也将自动代理 OCR / 语音 / 文档转换 / 知识库请求至 Web 底座，若在「本机直连单点服务」启用了某项单点覆盖则优先走单点服务，未配置的能力一律 Fail-Loud 返回明确中文 JSON 的 HTTP `503`。

## 五、如何安装外部离线插件与 `dsh-audit-plugin` 联调

1. 本仓完整保留上游原生 `plugin-manager`、`PROTECTED_PLUGINS` 与「设置 → 桌面工具箱」，不将垂直业务源码混入桌面底座。
2. 安装 `dsh-audit-plugin` 产出的离线包（`@dsh-audit/desktop-plugin` `.tgz` 或本地目录）时，可通过以下任一方式完成：
   - 在应用内打开 **「设置 → 桌面工具箱 → 离线插件包（.tgz）」**，输入本机绝对路径并交由原生插件管理器安装；
   - 或在「设置 → 插件」原生入口导入，或运行业务包自带离线脚本写入当前用户 `$DSH_HOME`（Windows 默认 `%USERPROFILE%\.dsh`）。
3. **扫描件 OCR / 文档能力无缝对接**：桌面 Host 启动时自动向进程环境与 `ctx.shellEnv` 注入 `DSH_OPEN_API_URL=http://127.0.0.1:<port>/api/open/v1` 与 `DSH_SPEECH_TRANSCRIBE_URL`；审计插件无需单独配置密钥即可直接复用本地 `127.0.0.1:18935/api/open/v1/ocr/*` 转发至已连 Web 底座或本机单点 OCR 服务。
4. 升级桌面客户端本体时不会清理用户 `$DSH_HOME` 中的会话记录、`xiaoxin-desktop.json`、`.dsh-meow/memory.db`、自定义技能/预设及已安装外部插件。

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
4. 运行内网门禁与回归测试（`python3 tools/intranet-check.py --strict`、`pnpm run build:artifacts`、`pnpm run verify-cordis-config`、`pnpm run verify-client-ui-i18n`、`pnpm exec vitest run apps/desktop/tests/intranet-egress.spec.ts packages/intranet/xiaoxin-desktop/tests/`），全部通过后更新本手册基线 tag 并提交 PR。

## 七、Windows 未签名安装包构建与 GitHub Actions CI

- **本地 Windows x64 构建前提**：Windows x64 环境、Node `>= 24.9`、`pnpm@11.28.5` 及 [apps/desktop/packaging/README.zh.md](../../apps/desktop/packaging/README.zh.md) 列出的工具链；**无需 `.env.windows`、代码签名证书或公网更新配置**。
- **可选预装净化离线插件目录**：

```sh
node apps/desktop/scripts/prepare-intranet-plugins.mjs --source <离线插件目录> --out apps/desktop/.desktop-build/intranet-plugins
# 如需在 Univer 许可证到期前或按策略禁用 dsh-univer-office，追加 --disable-univer-office 或设 DSH_INTRANET_ENABLE_UNIVER_OFFICE=0
```

- **一键构建未签名 Windows x64 安装包**（自动输出 `渝电小信` 品牌 `xiaoxin-desktop-<version>-win-x64-unsigned.exe`）：

```sh
pnpm install --frozen-lockfile
pnpm run package:desktop:win:x64:unsigned
```

- **GitHub Actions 自动构建**：推送 `main` / `master` / `v*` 标签或手动触发 `.github/workflows/intranet-windows-package.yml`（`windows-latest` runner），自动运行 `intranet-check.py --strict`、零外连单测与未签名 Windows x64 NSIS 打包并上传 Artifact `xiaoxin-desktop-win-x64-unsigned`。

## 八、未验证边界台账（Honest Unverified Ledger）

> 凡未在真实目标环境实测的项目一律如实登记于此；严禁以静态检查或单测替代真机验收。

| 编号 | 待验证项 | 当前状态 | 真实闭环条件 |
| --- | --- | --- | --- |
| U1 | 本机 Linux 开发环境 Node 24.24.0 下的构建、类型检查、Cordis/i18n/文档门禁、全部新增/受影响单元测试、实机 built-Host `welcome-flow.e2e.ts` 及本机真实 Chrome 浅/深双主题全动作 UI 走查（品牌、导航裁剪、内网模型增删、本机 SQLite 个人记忆增删、9 项离线技能加载，0 console error / 0 4xx/5xx） | 已在 Linux x64（Node `v24.24.0` + `pnpm@11.28.5` + Google Chrome）实跑通过（具体原始结果见本次交付报告） | 每次提交或上游合并后在 CI 中持续回归 |
| U2 | Windows x64 真实 `windows-latest` Runner / 物理机完整 NSIS `.exe` 打包、断网实机安装、双模欢迎页交互与原生托盘/终端/受控浏览器运行 | `windows-latest` CI 完整 NSIS `.exe` 打包（`xiaoxin-desktop-0.2.2-rc.2-win-x64-unsigned.exe`）与 `渝电小信.exe` 打包运行时冒烟已通过（`#49347929495`）；真实 Windows x64 物理机断网安装、双模欢迎页与原生托盘/终端/受控浏览器界面走查尚未在实机闭环 | 在真实 Windows x64 断网/内网物理机安装 `xiaoxin-desktop-0.2.2-rc.2-win-x64-unsigned.exe` 完成全链路界面走查 |
| U3 | 真实单位内网大模型网关（含非标准 `exact` 路径、原样 `Authorization`、`TSAK-Authorization`、`extraBody`）、真实「渝电小信 Web 底座」单向拉取及 `@dsh-audit/desktop-plugin` 真包实机联调 | 未实测（当前仅使用本机 `127.0.0.1` mock 上游服务器完成集成单元测试） | 在企业内网实机连通真实内网大模型与 Web 底座，并安装真实 `dsh-audit-plugin` 离线 `.tgz` 完成端到端扫描件 OCR 与审计走查 |
| U4 | 精选离线第三方插件包实包（`dsh-md-plus`、`meow-memory`、`dsh-univer-office@0.6.2` 等）在 Windows 客户端内的联合加载 | 未实测（当前 `prepare-intranet-plugins.mjs` 仅以临时合成测试目录验证净化与清单生成，未注入真实第三方 `.tgz` 二进制源目录） | 在内网离线构建机通过 `--source <离线插件黄金包目录>` 注入真实插件包并完成实机冒烟 |
