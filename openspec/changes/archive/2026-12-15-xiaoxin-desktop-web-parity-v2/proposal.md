# Proposal

- **GitHub Issue**: `N/A（维护者直派，基于 #1 推进桌面极客版 Web 能力全量对齐）`
- **涉及能力域**: `openspec/specs/desktop-packaging`、`openspec/specs/local-cloud-bridge`、`openspec/specs/plugin-ecosystem`

## Why

首版 Windows 未签名安装包虽已完成公网裁剪、双模配置与品牌换装，但实机安装核验暴露出四项与「渝电小信 Web 版（`dsh-web-intranet`）」开箱体验的显著差距：
1. **13 个精选净化离线插件未打包进 `.exe`**：构建期 `prepare-intranet-plugins.mjs` 未从清单自动拉取并清洗社区插件，导致打包产物中 `intranet-plugins-manifest.json` 全为 `missing`，用户首次运行缺少 `dsh-univer-office`、`dsh-md-plus`、`dsh-genui`、`dsh-ppt`、`meow-memory`、`gongwen-skill`、`dsh-kill-ai-slop`、`@showin2333/dsh-plugin-share-image` 等 Web 版同款核心插件，也未自动启用官方内置的 `session-titles` 与 `session-search`。
2. **「工具箱」被藏在设置子页，且 Web 底座目录路径与真实网关不匹配**：左侧栏缺少直达的「工具箱」顶级页面；`toolbox-service.ts` 与 `loopback-bridge.ts` 误请求不存在的 `/api/open/v1/toolbox/catalog` 且仅拼接 `/api/open/v1/*`，未兼容 `dsh-web-intranet` 真实开放网关前缀 `/services/platform/api/open/v1/*` 以及真实端点 `/catalog`、`/directory/presets`、`/directory/skills` 与 `/mcp` / `/{service_id}/mcp`。
3. **`dsh-open` 命令行与跨平台技能运行底座未闭环**：内置技能文档直接调用 `dsh-open ocr/diarize/image/decide/...`，但 `$DSH_HOME/bin/` 未预装零第三方依赖的 `dsh-open.py` 及 Windows 启动脚本，且图表脚本未兼容 Windows 系统字体路径。
4. **独立审计离线插件交付路径需明确闭环**：需坚守三仓边界（绝不把审计代码混入 `dsh-intranet`），由独立仓 `dsh-audit-plugin` 单独产出离线 `.tgz` 插件包并经桌面工具箱/原生插件管理器安装。
5. **中小窗口内网模型反复双压缩死循环**：上游 `@deepseek-ai/dsh-compaction-basic` 按 1M 窗口写死 `headroomTokens = 65,536` 且桌面直连节点默认 `maxTokens = 100,000`，导致 128K/200K 内网模型的自动压缩触发线被硬压至 48.8% 甚至更低，紧贴不可压缩底盘（~61K）触发每步双次重复压缩。

## What Changes

1. **构建期自动拉取、净化并预装 13 个精选社区插件 + 2 个官方扩展包进单 `.exe`（`desktop-packaging`）**：
   - 新增 `apps/desktop/scripts/curated-intranet-plugins.json`（与 `dsh-web-intranet/deploy/plugins-manifest.json` 唯一清单对齐：11 个默认启用社区插件 + 2 个可选预装社区插件 + 2 个官方可选 bundle，显式排除 Web 专属 `dsh-sgcc-sso-auth`）。
   - 升级 `apps/desktop/scripts/prepare-intranet-plugins.mjs`：保留现有 `--source <dir>` 纯离线模式，新增 `--fetch` 构建期模式，在隔离临时目录执行 `npm install --omit=dev --ignore-scripts --no-audit --no-fund --legacy-peer-deps` 拉取目标架构 Windows x64 依赖闭包，执行全套桌面内网净化（剥离严格 `engines`、生命周期脚本、`@stardustlc/dsh-updates`、`gongwen-skill` 失效 client 入口与公网脚本、公网遥测与 URL、`@showin2333/dsh-plugin-share-image` 替换为「渝电小信」品牌、`meow-memory` 中文+隐私默认、`dsh-genui` `plus` 默认、`dsh-md-plus` 去悬浮齿轮、`dsh-univer-office` 零遥测默认），经 `scanPluginDirectoryForEgress` 强门禁校验后写入 `resources/intranet-plugins/`。
   - 在 `apps/desktop/src/project-manager.ts` 与 `apps/desktop/src/main.ts` 实现幂等首次启动播种 `seedPrebundledIntranetPlugins()`：将 `resources/intranet-plugins/node_modules/` 同步至 `$DSH_HOME/profiles/node_modules/`（保持 `profiles/desktop/package.json` `dependencies` 洁净以免离线 `pnpm add` 触网或裁剪预装包），通过 `.xiaoxin-seeded-plugins.json` 记录已播种 ID，首次自动启用默认插件与 2 个官方扩展，且后续尊重用户在工具箱或原生插件管理器中的停用选择。
2. **新增左侧栏顶级「工具箱」页面与 Web 底座真实开放网关全量对齐（`plugin-ecosystem`、`local-cloud-bridge`）**：
   - 在 `packages/intranet/xiaoxin-desktop/src/client/` 注册左侧栏 `sidebar.panellist` + `main` 顶级「工具箱」页面（与原生「插件」「设置」并列直达），聚合展示「内置精选插件（含启停开关与快速跳转原生插件管理器）、本地技能库、MCP 服务（含一键挂载 Web 底座 Streamable-HTTP MCP）、自定义数字员工、离线 `.tgz`/`.zip` 导入与 Web 底座真实目录同步」。
   - 升级 `loopback-bridge.ts`：自动探测并兼容 `/services/platform/api/open/v1/*` 与 `/api/open/v1/*` 两种底座路径，扩展能力分类覆盖 `ocr`、`speech`、`doc`、`kb`、`llm`、`image`、`embedding`、`rerank`、`library`、`idp`、`directory`、`decision`、`collab`、`mcp`、`catalog`。
   - 升级 `toolbox-service.ts`：对齐真实 Web 底座端点 `GET .../api/open/v1/catalog`、`GET .../api/open/v1/directory/presets`、`GET .../api/open/v1/directory/skills`，支持一键将 Web 底座开放服务挂载为本机 `streamable-http` MCP 服务（经本机 `127.0.0.1:18935/api/open/v1/<id>/mcp` 回环桥自动附带密钥，不向配置文件暴露明文密钥）。
3. **预装零外部依赖 `dsh-open.py` CLI 与跨平台技能完善（`desktop-packaging`、`local-cloud-bridge`）**：
   - 在 `packages/intranet/xiaoxin-desktop/bin/` 随包分发纯 Python 标准库版 `dsh-open.py`（覆盖 `catalog`、`directory`、`library`、`kb`、`agent`、`convert`、`extract`、`archive-list`、`archive-extract`、`ocr`、`asr`、`diarize`、`tts`、`image`、`embed`、`rerank`、`decide`、`call` 全子命令与 `soffice` 兼容模式，默认指向 `DSH_OPEN_API_URL`）。
   - `skills-installer.ts` 幂等同步全部技能完整目录树及 `$DSH_HOME/bin/dsh-open{,.py,.cmd}`，通过 `shellEnv` 注入 `DSH_OPEN_CLI` / `DSH_OPEN_BIN_DIR` 并将 `$DSH_HOME/bin` 追加到子进程 `PATH`；同时为 `skill-chart-report/scripts/build_chart.py` 增加 Windows 系统字体探测兜底。
4. **按模型上下文窗口百分比动态计算自动压缩余量（`local-cloud-bridge`）**：
   - 升级 `packages/compaction/compaction-basic/`：新增与 `headroomTokens` 互斥的 `headroomRatio`（默认 `0.08`、封顶 `65,536` tokens，摘要默认上限 `16,384` tokens），1M 窗口行为与上游完全一致，128K/200K/64K/32K 中小上下文模型稳定在 ~79%–80% 触发压缩，彻底消除反复双压缩死循环。
   - 同步将 `packages/intranet/xiaoxin-desktop/src/config-store.ts` 直连模型默认值调整为 `contextWindow: 128_000`、`maxTokens: 16_384`，避免虚假的 100K 输出预留挤占上下文空间。
5. **独立审计离线插件 `.tgz` 交付（跨仓解耦说明）**：
   - 保持 `dsh-intranet` 零业务代码；在独立仓 `dsh-audit-plugin` 内核对并打包桌面离线审计 `.tgz` 交付物（明确说明桌面轻量混合模式与完整 Windows 离线二进制组件的边界）。

### 目标边界（In Scope / Out of Scope）

- **In Scope**：`dsh-intranet` 内的构建期精选插件拉取/净化/打包、首启幂等播种、左侧栏顶级「工具箱」工作台、Web 底座真实开放网关（含 `/services/platform/api/open/v1/*` 与一键 MCP 挂载）、零依赖 `dsh-open` CLI 随包分发、按上下文比例计算的自动压缩余量修复及 Windows CI 自动产出单 `.exe`。
- **Out of Scope**：不修改 `dsh-web-intranet` 源码；不将 `dsh-audit-plugin` 业务源码或依赖混入 `dsh-intranet`；不引入公网运行期自动下载；不删除 `PROTECTED_PLUGINS` 或原生 `plugin-manager`。

### 上游合并冲突控制策略

- 上游文件仅定点修改 `apps/desktop/src/project-manager.ts`、`apps/desktop/src/main.ts`、`apps/desktop/scripts/prepare-intranet-plugins.mjs` 及 `packages/compaction/compaction-basic/src/{types,config,index}.ts`（向后完全兼容显式 `headroomTokens` 配置）。
- 左侧栏「工具箱」页面、Web 开放网关协议升级与 `dsh-open` CLI 全部分离封装在独立包 `packages/intranet/xiaoxin-desktop/` 中。

## Capabilities

### Modified Capabilities
- `desktop-packaging`: 升级构建期插件拉取/净化管线（支持 `--fetch` 打包 13 个精选社区插件与 2 个官方扩展进单 `.exe`）、首次启动幂等播种机制及 `dsh-open` 零依赖 CLI 分发
- `local-cloud-bridge`: 兼容 `/services/platform/api/open/v1/*` 与 `/api/open/v1/*` 双路径自动协商，覆盖 Web 开放网关全能力域与 Streamable-HTTP MCP 透明代理，并将自动压缩余量收敛为按上下文窗口比例计算（默认 `8%` 封顶 `64K`）配合合理的 `128K/16K` 默认输出上限
- `plugin-ecosystem`: 注册左侧栏顶级「工具箱」页面，对接真实 Web 底座 `/catalog`、`/directory/presets`、`/directory/skills` 并支持一键挂载底座 MCP 与展示/启停全部预装精选插件
