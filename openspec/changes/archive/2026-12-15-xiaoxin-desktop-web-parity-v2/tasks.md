# Tasks: Xiaoxin Desktop Web Parity v2

## 1. 构建期 15 个精选插件拉取、净化与首启幂等播种（`desktop-packaging`）

- [x] 1.1 新增 `apps/desktop/scripts/curated-intranet-plugins.json`，完整声明 11 个默认启用社区插件、2 个可选预装社区插件及 2 个官方可选扩展包（与 `dsh-web-intranet/deploy/plugins-manifest.json` 对齐，排除 Web 专属 `dsh-sgcc-sso-auth`）。
- [x] 1.2 升级 `apps/desktop/scripts/prepare-intranet-plugins.mjs`：新增 `--fetch` 构建期模式与桌面内网全量净化器（清洗 `package.json`、`dsh-univer-office`、`dsh-md-plus`、`dsh-genui`、`@showin2333/dsh-plugin-share-image`、`meow-memory`、`gongwen-skill`、`dsh-ppt` 及通用公网 URL），保留原有 `--source` 离线模式并通过 `scanPluginDirectoryForEgress()` 强门禁。
- [x] 1.3 在 `apps/desktop/src/project-manager.ts` 与 `apps/desktop/src/main.ts` 实现幂等首启插件播种 `seedPrebundledIntranetPlugins()`（同步 `resources/intranet-plugins/node_modules/` 至 `$DSH_HOME/profiles/node_modules/` 并按 `.xiaoxin-seeded-plugins.json` 首次自动启用默认插件且尊重用户后续停用）。
- [x] 1.4 编写并运行 TDD 单元测试覆盖 `prepare-intranet-plugins.spec.ts`（净化规则、manifest v2、违规签名 Fail-Loud）与 `project-manager.spec.ts`（首次播种、升级补种、尊重用户手动关闭与既有数据保护）。

## 2. 左侧栏顶级「工具箱」页面、Web 底座真实开放网关与动态压缩余量（`plugin-ecosystem`、`local-cloud-bridge`）

- [x] 2.1 升级 `packages/intranet/xiaoxin-desktop/src/loopback-bridge.ts` 与 `config-store.ts`：支持 `/services/platform/api/open/v1/*` 与 `/api/open/v1/*` 双路径自动协商并持久化 `openApiPrefix`，扩展全开放能力域分类与透传。
- [x] 2.2 升级 `packages/intranet/xiaoxin-desktop/src/toolbox-service.ts`、`http-routes.ts` 与 `types.ts`：替换为真实 Web 底座 `/catalog`、`/directory/presets`、`/directory/skills` 并发拉取，新增预装插件状态投影、启停切换与一键挂载 Web 底座 Streamable-HTTP MCP 接口（经本机回环桥转发，零明文密钥落盘）。
- [x] 2.3 在 `packages/intranet/xiaoxin-desktop/src/client/` 注册左侧栏 `sidebar.panellist` + `main` 顶级「工具箱」工作台页面（含内置精选插件、技能库、MCP 服务、自定义数字员工、离线 `.tgz`/`.zip` 导入与 Web 底座目录同步），全部文案纳入 `locales.ts` 字典并通过 `verify-client-ui-i18n`。
- [x] 2.4 升级 `packages/compaction/compaction-basic/` 引入按上下文窗口百分比计算的 `headroomRatio = 0.08`（封顶 `65,536` tokens）并将 `xiaoxin-desktop` 默认模型参数调整为 `128,000 / 16,384`，消除中小上下文模型反复双压缩死循环。
- [x] 2.5 补充并运行 `loopback-bridge.spec.ts`、`toolbox-service.spec.ts`、`toolbox-section.client.spec.tsx` 与 `compaction-basic.spec.ts` 单元测试覆盖全部新逻辑。

## 3. 零依赖 `dsh-open` CLI 与跨平台技能底座（`desktop-packaging`、`local-cloud-bridge`）

- [x] 3.1 新增纯 Python 标准库版 `packages/intranet/xiaoxin-desktop/bin/dsh-open.py`（零第三方依赖），覆盖全部开放网关子命令与 `soffice` 桥接模式。
- [x] 3.2 升级 `skills-installer.ts` 与 `src/index.ts`，幂等安装 `dsh-open.py` / `dsh-open` / `dsh-open.cmd` 至 `$DSH_HOME/bin/` 并通过 `shellEnv` 注入 `DSH_OPEN_CLI` / `DSH_OPEN_BIN_DIR` 与 `PATH`；为 `skill-chart-report/scripts/build_chart.py` 补充 Windows 字体路径兼容。
- [x] 3.3 编写并运行 `skills-installer.spec.ts` 单测及 `python3 bin/dsh-open.py --help` 冒烟验证。

## 4. 独立审计离线 `.tgz` 插件打包与 Windows 全量安装包 CI

- [x] 4.1 核验 `500234xx/dsh-audit-plugin` 打包链路与最新 `v0.7.6` 交付物（确认 `open-ocr.ts` 原生消费 `DSH_OPEN_API_URL=http://127.0.0.1:18935/api/open/v1`，明确说明混合模式 `.tgz` 与 Windows 原生离线运行时 `BUILD-WINDOWS.ps1` 的边界，绝不向 `dsh-intranet` 混入审计源码）。
- [x] 4.2 更新 `.github/workflows/intranet-windows-package.yml` 启用 `--fetch --require-all` 打包全部 13 个精选净化社区插件，并在打包前验证 `intranet-plugins-manifest.json` 零 `missing`。

## 5. 收尾三道防线验收与归档同步

- [x] 5.1 运行仓内静态与构建门禁：`openspec validate --all --strict --no-interactive`、`python3 tools/intranet-check.py --strict`、`pnpm run build:artifacts && pnpm run build:check`、`oxlint` / `verify-client-ui-i18n` / `verify-no-unknown-casts` / `verify-export-jsdoc` / `verify-cordis-config` / `gen-config-catalog` / `vitest`（18 组 247 项单测全绿）。
- [x] 5.2 派发独立只读盲审子智能体审查全部改动 diff 并修复全部 P0/P1 问题；在本机真实 Host + Chrome 浏览器中完成浅/深双主题下左侧栏「工具箱」（15 插件、9 技能、6 页签）与「内网模型与服务」动作级实测（0 console error、0 4xx/5xx）。
- [x] 5.3 更新 `docs/intranet/README.md` 改动账本与 `docs/intranet/spec.md` 修订记录，归档 OpenSpec 变更，推送 `master` 触发 GitHub Actions `windows-latest` 构建并核验最新 `.exe` 与 `intranet-plugins-manifest.json`，如实声明未验证边界。
