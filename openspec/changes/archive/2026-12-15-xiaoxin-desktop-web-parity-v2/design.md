# Design: Xiaoxin Desktop Web Parity v2

## 1. 架构总览与改动收敛

本次升级严守 `docs/intranet/AGENTS.md` 六条不变式与「桌面单向拉云端、三仓零业务耦合」边界，全部改动分为 3 个正交模块：

1. **构建期精选插件闭包装配 + 首启幂等播种（`apps/desktop/`）**：
   - 唯一声明文件：`apps/desktop/scripts/curated-intranet-plugins.json`，登记 13 个社区插件（11 默认启用 + 2 可选预装）与 2 个官方可选 bundle（`@deepseek-ai/dsh-experimental-session-titles-bundle`、`@deepseek-ai/dsh-experimental-session-search`），显式排除 Web 容器专属 `dsh-sgcc-sso-auth`。
   - 构建脚本：`apps/desktop/scripts/prepare-intranet-plugins.mjs`：
     - 保留既有 `--source <dir>` 纯离线装配模式与全部导出符号（兼容既有单测与无公网构建机）；
     - 新增 `--fetch` 模式（供 GitHub Actions `windows-latest` 使用）：在隔离临时目录创建 `package.json`，剔除 `dsh-ppt` 的 `@stardustlc/dsh-updates` 传递拉取（通过 `overrides` 或安装后删除目录与 `package.json` 依赖声明），执行 `npm install --omit=dev --ignore-scripts --no-audit --no-fund --legacy-peer-deps` 下载目标平台依赖闭包；
     - 对所有已安装目录执行与 `dsh-web-intranet/deploy/instance/community-bundles.py` 同源但适配桌面根目录（无 JupyterHub `/user/<username>` 前缀需求）的净化处理：
       - `package.json` 清洗：移除 `engines`、`scripts.{pre,post}{install,uninstall}`、`bundleDependencies`、`dsh.compatibility`、`dsh.engines`，放宽 `@deepseek-ai/*` `peerDependencies` 为 `*` 并设 `peerDependenciesMeta[*].optional = true`，剔除未落盘的异构 `optionalDependencies`，确保 `dsh.kind = "plugin"` 且不含 `appKind = "business-app"`；
       - 专项插件净化：
         - `dsh-univer-office`：`cordis.patch.yml` 与 `lib/index.js` 默认 `telemetry: false`，清理 `lib/build-info.json` 的 `telemetryEndpoint`；
         - `dsh-md-plus`：隐藏右下角悬浮齿轮按钮；
         - `dsh-genui`：默认 `promptMode: plus`、`showPromptToggle: false`，清理公网示例图链接；
         - `@showin2333/dsh-plugin-share-image`：移除官方鲸鱼与 HARNESS 字标，替换为「渝电小信」六角脉冲棱镜印记（`#006b5b`）；
         - `meow-memory`：默认 `promptLang: 'zh'`、`privacy.enabled: true`，关闭首次容器路径提示与重复设置页；
         - `gongwen-skill`：移除 `dsh.client`（避免依赖 Web 停用槽位）、禁用野生 `gongwen-writing` 预设、替换 `netcheck.py`/`update_cmds.py` 与公网字体/PyPI/搜索调用为纯离线替身；
         - `dsh-ppt`：移除 `@stardustlc/dsh-updates` 依赖并中和主机与客户端中的更新检查调用（桌面版保留本机系统回收站与本机磁盘语义，不强改容器路径 `/home/dsh/工作空间`）；
         - 通用公网 URL 清洗：对标记 `neutralizePublicNet` 的插件与全部已知遥测/CDN/DeepSeek 公网签名进行清洗，最后由 `scanPluginDirectoryForEgress()` 做整树 Fail-Loud 终审（一旦残留任何禁止签名立即删除输出并抛错终止 CI）。
     - 输出目录结构：`apps/desktop/.desktop-build/intranet-plugins/` 包含 `intranet-plugins-manifest.json`（含 `schemaVersion: 2`、`bundledNodeModules: "node_modules"`、`curatedPlugins: [...]`、`officialBundles: [...]` 以及向后兼容的 `staged`/`missing`/`disabledOptional` 字段）与完整扁平化的 `node_modules/`，由 `electron-builder-config.mjs` 既有 `extraResources` 原样打入 `resources/intranet-plugins/`。
   - 首启幂等播种：`apps/desktop/src/project-manager.ts` 新增导出函数 `seedPrebundledIntranetPlugins(profileDir, prebundledDir)`，在 `DesktopProjectManager.applyRelease()`（以及 `apps/desktop-host/src/index.ts` 启动防御层）中调用：
     - 定位 `resources/intranet-plugins`（受环境变量 `DSH_INTRANET_PREBUNDLED_PLUGINS_DIR` 覆盖，便于开发与单测）；
     - 读取 `intranet-plugins-manifest.json`，将 `node_modules/` 中目标插件及传递依赖按包名增量同步至 `$DSH_HOME/profiles/desktop/node_modules/`（按版本号比对：仅在缺失或预装版本更新时复制，绝不覆盖用户手动安装的第三方扩展）；
     - 维护状态账本 `$DSH_HOME/profiles/desktop/.xiaoxin-seeded-plugins.json`（记录 `seededIds`）：
       - 仅对**尚未在 `seededIds` 中出现过**的默认启用插件（11 个社区插件 + 2 个官方扩展），将其写入 `package.json` 的 `dsh.profile.bundles`（社区插件同步登记在 `dependencies` 为 `file:./node_modules/<pkg>` 或精确版本号，确保原生 `plugin-manager` 可识别版本与启停状态）；
       - 仅预装但 `defaultEnabled: false` 的 2 个社区插件（`dsh-xmind-excel`、`@jeffreylong/dsh-mindmap`）仅复制文件到 `node_modules/` 并在 `dependencies` 中就绪（或由工具箱展示状态供用户一键启用），不强制加入激活列表；
       - 一旦写入 `seededIds`，即使用户后续在原生「插件管理」中禁用或卸载，下次启动也绝不强行重新开启。

2. **左侧栏顶级「工具箱」页面 + Web 底座真实开放网关对齐（`packages/intranet/xiaoxin-desktop/`）**：
   - **客户端顶级入口**：
     - 在 `packages/intranet/xiaoxin-desktop/package.json` 的 `dsh.client.inject` 与 `devDependencies` 中补充 `@deepseek-ai/dsh-client-ui-layout`；
     - 在 `src/client/index.ts` 同时注册：
       - `sidebar.panellist`（`id: 'xiaoxin-toolbox'`, `order: 5`, 图标 `ToolboxPanelIcon`）与 `main`（`key: 'xiaoxin-toolbox'`, 页面 `ToolboxPage`）；
       - 保留 `settings.section` 中的「桌面工具箱」复用同一主体组件，确保从左侧栏和设置页双向可达；
       - 若可选服务 `ctx.get('pluginNavigation')` 可用，在「内置精选插件」页签提供一键跳转至原生「插件管理」具体包详情页的按钮（零重造插件启停引擎）。
   - **Web 开放网关双路径协议与全能力域代理（`src/loopback-bridge.ts`）**：
     - 新增纯函数 `buildHubOpenApiCandidates(baseUrl, openSubpath)` 与 `resolveHubOpenApiUrl(baseUrl, openSubpath, detectedPrefix)`：
       - 若用户输入 `http://host:8000/services/platform` 或 `http://host:8000/services/platform/api/open/v1`，精确归一不重复拼接；
       - 若用户输入根地址 `http://host:8000`，`probeCloudHub()` 与 `pullHubCatalog()` 优先探测 `${base}/services/platform/api/open/v1/...`，仅当收到 404 时回退 `${base}/api/open/v1/...`，并将探测到的真实前缀（`'/services/platform'` 或 `''`）持久化在 `CloudHubConfig.openApiPrefix` 中供 `XiaoxinLoopbackBridge` 零探测开销直接转发！
     - 扩展 `OpenGatewayCapability` 覆盖 `ocr | speech | doc | kb | llm | image | embedding | rerank | library | idp | directory | decision | collab | mcp | catalog | general`，确保 `dsh-open` 与 MCP 全部子路径精确转发或 Fail-Loud `503`。
   - **真实 Web 目录拉取与一键挂载底座 MCP（`src/toolbox-service.ts` + `src/http-routes.ts`）**：
     - 替换旧的 `/api/open/v1/toolbox/catalog` 为并发拉取真实 `dsh-web-intranet` 三个端点：
       1. `GET .../api/open/v1/catalog`（解析 `services` 数组，包含 `id`、`title`、`category`、`description`、`status`、`mcp_tool_names`、`mcp_url`）；
       2. `GET .../api/open/v1/directory/presets`（解析授权数字员工目录）；
       3. `GET .../api/open/v1/directory/skills`（解析授权技能目录）；
       - 若仅部分端点可用（如定制反向代理或精简测试桩），按端点优雅聚合而非整页崩溃；若全部失败则返回清晰中文错误。
     - 新增 `POST /api/xiaoxin-desktop/toolbox/hub-mcp-mount`：用户点击 Web 目录中任意提供 MCP 工具的开放服务，即可一键将其写入 `$DSH_HOME/mcp-servers.json` 并热注册到 `ctx.mcpManager`，目标 URL 指向本机回环桥 `http://127.0.0.1:<port>/api/open/v1/<serviceId>/mcp`（自动由回环桥在内存中附带 `ak-*` 密钥，零明文密钥落盘！）。
     - 在 `ToolboxSnapshot` 中新增 `bundledPlugins: readonly BundledPluginStatus[]`（读取 `intranet-plugins-manifest.json` 与当前 profile `package.json` 激活状态），让用户在「工具箱」首屏一眼看清全部 15 个预装精选插件的安装与启用状态。

3. **零外部依赖 `dsh-open` CLI 与跨平台技能完善（`packages/intranet/xiaoxin-desktop/`）**：
   - 在 `packages/intranet/xiaoxin-desktop/bin/dsh-open.py` 交付基于 Python 标准库（`urllib.request` / `json` / `base64` / `mimetypes`）实现的完整 `dsh-open` 2.0 CLI，无需用户预装 `httpx`；
   - `skills-installer.ts` 同步将 `dsh-open.py`、POSIX 启动脚本 `dsh-open` 与 Windows 启动脚本 `dsh-open.cmd` 幂等安装至 `$DSH_HOME/bin/`，并在 `src/index.ts` 通过 `shellEnv` 注入 `DSH_OPEN_CLI` / `DSH_OPEN_BIN_DIR` 并将 `$DSH_HOME/bin` 拼入 `PATH`；
   - 为 `skills/skill-chart-report/scripts/build_chart.py` 补充 Windows 字体路径（`C:/Windows/Fonts/msyh.ttc` 等）。

4. **按模型上下文窗口比例动态计算自动压缩余量（`packages/compaction/compaction-basic/` + `config-store.ts`）**：
   - 在 `packages/compaction/compaction-basic/src/{types,config,index}.ts` 引入与 `headroomTokens` 互斥的 `headroomRatio`（默认 `0.08`，单模型封顶 `65,536` tokens，比例模式摘要默认上限 `16,384` tokens）：
     - `1M` 窗口：`min(floor(1_000_000 * 0.08), 65_536) = 65_536`（与上游一致）；
     - `128K` 窗口（`O = 16_384`）：`threshold = 101_376`（`79.2%`），替代旧 `62_464`（`48.8%`），根治反复双压缩死循环；
     - `200K` 窗口（`O = 16_384`）：`threshold = 160_000`（`80.0%`）；`32K` / `64K` 小窗口同理稳定在 `79.5%`。
   - 将 `packages/intranet/xiaoxin-desktop/src/config-store.ts` 默认模型参数从 `200_000 / 100_000` 调整为 `128_000 / 16_384`。

## 2. 受影响文件清单（用于同步 `docs/intranet/README.md` 账本）

- 上游定点修改：
  - `apps/desktop/src/project-manager.ts`
  - `apps/desktop/src/main.ts`
  - `apps/desktop/scripts/prepare-intranet-plugins.mjs`
  - `packages/compaction/compaction-basic/src/{types,config,index}.ts`、`README.md`、`README.zh.md`、`tests/compaction-basic.spec.ts`
- 内网新增/演进：
  - `apps/desktop/scripts/curated-intranet-plugins.json`（新增）
  - `.github/workflows/intranet-windows-package.yml`
  - `packages/intranet/xiaoxin-desktop/bin/dsh-open.py`（新增）
  - `packages/intranet/xiaoxin-desktop/package.json`
  - `packages/intranet/xiaoxin-desktop/src/{types,config-store,loopback-bridge,toolbox-service,http-routes,skills-installer,index}.ts`
  - `packages/intranet/xiaoxin-desktop/src/client/{index,api,locales}.ts`
  - `packages/intranet/xiaoxin-desktop/src/client/{ToolboxSection,ToolboxPage,ToolboxPanelIcon}.tsx`
  - `packages/intranet/xiaoxin-desktop/skills/skill-chart-report/scripts/build_chart.py`
  - 对应单测：`apps/desktop/tests/{prepare-intranet-plugins,project-manager}.spec.ts`、`packages/intranet/xiaoxin-desktop/tests/{loopback-bridge,toolbox-service,skills-installer,intranet-models-section.client,toolbox-section.client}.spec.ts*`

## 3. 零公网外连与 Fail-Loud 保障

- 所有社区插件仅在 **CI 构建机（`--fetch`）** 拉取并就地净化，终审执行 `scanPluginDirectoryForEgress()` 强制拦截一切公网端点/遥测/更新器签名；终端用户安装与运行期零公网请求。
- `dsh-open.py` 与回环桥未配置 Web 底座或单点服务时返回明确 HTTP `503` 与中文 JSON 诊断，绝不伪造回退。
- `dsh-univer-office` 与上游 `office-kit` 并存时经 `smoke-packaged-runtime.ts` 与打包验收确认互不冲突。
