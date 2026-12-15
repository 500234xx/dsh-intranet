# PR 与交付审查约定

本仓库所有内网定制交付（含功能 PR、合并上游 PR 与维护者直派提交）共享同一套验收与审查标准，开发方自审与独立审查均按本页逐项核验。

## 一、追溯与文档同步（必检）

1. **需求来源与 OpenSpec 变更单清晰**：每次改动须关联对应的 GitHub Issue（如 `Closes #2` / `Ref #1`）及对应 OpenSpec 变更目录（`openspec/changes/<name>/` 或归档路径，极小单点修复注明 `N/A`）；缺需求来源的改动不得合并。
2. **规格与账本同提交更新**：凡变更用户可见界面、删减插件清单、修改默认配置项或调整改动文件范围，必须在同一交付内通过 OpenSpec 增量规格同步 `openspec/specs/<domain>/spec.md` 并更新 [spec.md](spec.md) 修订记录与 [README.md](README.md)（改动文件账本、配置说明与未验证边界台账）；如涉及不可逆架构取舍，在 [adr/README.md](adr/README.md) 登记新 ADR。

## 二、验证门禁与真实输出（必附）

1. **内网合规、OpenSpec 与 `I7` 运行时强校验原输出**：每次交付必须运行 `python3 tools/intranet-check.py --strict`（含 `I1`–`I7`：敏感信息/链接/上游文档兼容/预算配对/骨架 ADR/OpenSpec 强校验 + `I7` Cordis `inject` 与运行时冒烟）并贴出完整汇总输出（0 FAILED）。
2. **受影响范围的上游门禁与测试**：遵循根目录 [AGENTS.md](../../AGENTS.md) 的聚焦验证原则——按改动面运行对应的 `pnpm run build:artifacts`、`pnpm run build:check`、`pnpm run typecheck`、`pnpm run lint`、`pnpm exec vitest run <targets>`、`pnpm run verify-cordis-config`、`pnpm run verify-client-ui-i18n` 与 `pnpm run test:docs`，并在交付说明中列出实际执行命令与原始汇总；涉及新增行为必须有对应单元测试（TDD）与 Cordis 严格代理 `inject` 冒烟。
3. **外连断言测试（涉及删除公网模块或打包改动必跑）**：凡修改插件清单、Electron 主进程或打包脚本，必须运行外连断言测试（`apps/desktop/tests/intranet-egress.spec.ts`），确认构建产物与默认配置中零 `deepseeksvc.com`、`deepseek.com`、OTel 收集器与公网更新地址残留。
4. **未验证边界显式声明（必附）**：每次交付必须单列本次**未在真实目标环境实测的范围**（例如：Linux 云端环境未执行 Windows x64 安装包构建与实机安装、未在真实断网内网环境启动验收、未连真实内网模型实测等），严禁将单测或本地 mock 服务通过混同为真机验收通过。

## 三、开发后自动收尾触发门槛（零新增插件，无需用户催促）

本仓坚持「OpenSpec + Matt Pocock / DSH 仓内技能」单一主力体系（不叠装 Superpowers 等重复插件），以下收尾动作在满足触发条件时由 Agent 在向用户汇报前**强制自动执行**：

| 触发条件 | 强制自动收尾动作 | 通过判据 |
| --- | --- | --- |
| 任意代码、脚本或规格改动 | 运行 `python3 tools/intranet-check.py --strict`（`I1`–`I7`）+ `pnpm run lint` + 受影响 `vitest` / `verify-*` | 全部 0 报错；新增插件通过 Cordis 严格代理 `inject` 冒烟 |
| 改动源码、打包脚本或离线预装插件 | 运行 `pnpm run build:artifacts` + `pnpm run build:check`；若涉及预装插件则重跑 `prepare-intranet-plugins.mjs` 清空并重建 staged 目录 | 零半新半旧产物残留，生成最新显式清单与纯净 `lib/` |
| 单次改动 `>= 3` 个文件或新增功能 | 自动派发**独立只读子智能体**（遵循 `dsh-code-review` / Matt Pocock `code-review`）对 `git diff` 盲审六维洁净度 | 全部「必须改」清零并复跑门禁后方可向用户交付 |
| 改动用户可见 UI 或 Host HTTP/RPC 接口 | 在可起栈环境中启动真实最新服务，由浏览器子智能体执行**动作级点测**（覆盖核心增删改、探测与异常提示）；环境物理受限时登记未验证台账 | 真栈走查达到 `0 console error` + `0 4xx/5xx`，或明确写入未验证边界台账 |

## 四、六维代码洁净度必检清单

1. **源头直改，无遮羞布与兼容债**：删除的模块从运行时清单、代码引用与打包产物三处同步清零，不留“配置藏起来”的半截实现、双轨补丁或僵尸旧按钮。
2. **改动收敛，冲突面最小**：无顺手改动的无关上游文件，无未引用的死代码、残留调试日志或个人本机路径。
3. **零外连与零密文安全**：无任何公网默认端点复活、无硬编码 Key/Token/真实内网 IP，凭据只存本机配置或原生 `credentials`。
4. **上游契约、Cordis 生命周期与类型洁净**：无新增 `as unknown`、公开导出具备 JSDoc、Cordis `ctx.get(...)` 全部声明于 `inject` 且 `ctx.effect()` 卸载干净、客户端可见文案走 locale 字典、文件末尾单换行。
5. **Fail-Loud 与异常可诊断**：网络断连、鉴权失败、配置缺失、未配置开放能力均有清晰本地化反馈（如中文 JSON 503），不静默吞错。
6. **纯净构建、零半新半旧产物与用户数据保活**：产物由最新源码干净重建、预装插件目录先清空再生成清单、升级或重启绝不破坏用户 `$DSH_HOME` 中既有配置/记忆/技能/外部插件。

## 五、审查结论输出格式

独立盲审或交付汇报按以下四节输出，每条问题须标明 `文件:行号` 与依据：

- **必须改**：违反零外连/零密文红线、Cordis `inject` 漏声明、需求验收不达标、残留被删模块或旧按钮、缺文档同步或未附真实门禁输出。
- **建议改**：不影响正确性但能进一步缩小上游改动面、提升可读性或简化实现的点。
- **没问题**：已实际核查、独立盲审与实跑确认通过的链路要点（含动作级点测结果或聚焦门禁摘要）。
- **未验证边界**：明确列出尚未在目标物理机或真实内网实测的项目及后续闭环条件。
