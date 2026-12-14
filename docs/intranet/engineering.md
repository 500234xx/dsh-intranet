# 工程准则与上游合并策略

本页定义 `500234xx/dsh-intranet` 在改造上游 `deepseek-ai/deepseek-harness` 源码时的工程实现铁律与长期合并上游维护策略，开发与审查共同遵守。

## 一、实现铁律

1. **源头直改，真删不假藏**：内网版不需要的公网模块（DeepSeek 账号/官方模型、遥测与反馈、公网搜索、自动与强制更新）必须在配置清单、Electron 壳逻辑与依赖装配链中彻底移除，确保运行时清单与最终安装包均不存在残留；禁止用 `display: none` 遮羞布或静默空返回包装绕过根因。
2. **改动收敛，降低上游合并冲突**：改造尽量收口在少数装配边界、桌面入口与新增独立模块，不对无关上游文件做顺手重构或格式化；每新增或改动一处上游文件，必须在 [README.md](README.md) 的「改动文件账本」同步登记路径与改动目的。
3. **Fail-Loud 与错误可观测**：内网模型地址不可达、鉴权失败、配置缺失或离线插件安装异常时，必须返回明确、可操作的本地化错误提示；严禁静默吞异常、自动回退到公网默认端点或编造默认 Key。
4. **零密文、零真实内网拓扑与零个人路径**：任何源码、测试夹具、示例配置、CI 脚本与文档中均禁止出现真实 API Key、Token、口令、企业真实内网 IP/域名或个人开发机绝对路径（文档示例统一使用 `<ip>`、`http://<intranet-host>:19000/...` 等占位符）；用户配置的模型 Key 只能写入本机 DSH 配置或原生 `credentials` 存储。
5. **遵守上游代码、Cordis 生命周期契约与单一主力技能体系**：凡改动 `packages/` 与 `apps/` 下的 TypeScript/React 代码，必须继续遵守根目录 [AGENTS.md](../../AGENTS.md) 与 [防御模式](../../docs/defensive-patterns/README.md)：全 ESM（`.ts` 相对导入）、Cordis 贡献走 `ctx.effect()`/`ctx.on()`、顶层 `export const inject` 严守 Cordis v4 数组契约（仅列必选服务，严禁误用 `{ required, optional }` 对象导致插件永久 pending；可选服务一律走 `ctx.inject(['svc'], scope => ...)` 响应式挂载并登记于 `OPTIONAL_HOST_SERVICES`，由 `tools/intranet-check.py` `I7` 与真实 Cordis `Context` 激活单测强拦）、错误使用 `HarnessError`、零新增 `as unknown`、公开导出写清 JSDoc、客户端用户可见文案统一进入 locale 字典（过 `verify-client-ui-i18n`）；同域只保留 OpenSpec + Matt Pocock / DSH 仓内技能一套主力研发框架，不叠装 Superpowers 等重复技能包。
6. **保持上游文档门禁全绿**：本目录 `docs/intranet/` 已在 `scripts/translation-pairing.manifest.json` 中登记目录排除，无需编写英文双语副本；但仍须遵守上游文档门禁要求——每段正文独占一行物理行（`verify-md-wrap`）、所有相对链接有效（`verify-md-links`）、禁止写入 7–40 位含十六进制字母的 commit hash（用 tag `dsh-v0.2.2-rc.2` 或 PR/Issue 号替代，`verify-repository-references`）、禁止写入禁用旧词（`verify-concrete-terms`）、文件末尾保留单个换行（`git diff --cached --check`）。

## 二、保护边界（严禁误删）

1. **受保护核心插件（`PROTECTED_PLUGINS`）**：`plugin-manager`、`api-gateway`、`host-webserver`、`client-modules`、`client-connection`、`api-remotes`、`api-remote-access`、`typert-registry`、`tools`、`hmr`、`timer` 等核心插件一律保持可用，确保离线插件安装、本地回环通信与热加载链路完整。
2. **内网增替边界（对齐 ADR 0001）**：`harness-dev-context`、`client-hmr`、`ui-sidebar-browser`、`session-title-llm`、`mcp-manager`、`skill-office` 等原生极客能力继续完整保留；`ui-brand-official` 在 `packages/intranet/xiaoxin-desktop/cordis.patch.yml` 中停用并由「渝电小信」品牌槽位一对一替换；`office-kit` 默认可由 `prepare-intranet-plugins.mjs` 装配的 `dsh-univer-office` 替代，同时保留 `--disable-univer-office` 开关以便随时切回上游 `office-kit`。
3. **零业务耦合**：不将审计或其他垂直业务场景代码合入本仓；外部插件统一以本地目录或离线 `.tgz` 形态通过插件管理器安装。

## 三、上游同步与合并规约

1. **分支与远端约定**：本地保留 `origin`（指向 `500234xx/dsh-intranet`）与只读 `upstream`（指向官方 `deepseek-ai/deepseek-harness`）；合并上游统一针对官方发布 tag（当前基线为 `dsh-v0.2.2-rc.2`），不追踪不稳定的中间提交。
2. **合并前核对**：执行 `git fetch upstream --tags` 后，先对照 [README.md](README.md) 中的「改动文件账本」评估受影响文件，在独立升级分支（如 `chore/merge-upstream-dsh-vX.Y.Z`）执行合并。
3. **冲突处理铁律**：凡上游重新引入被本仓删除的公网/账号/遥测/更新条目，必须按 [spec.md](spec.md) 坚持删除，不得在冲突解决时误放回公网端点。
4. **合并后必检**：合并完成后重跑 `python3 tools/intranet-check.py --strict`、外连断言测试、核心单测、类型校验与 Windows 安装包 CI 冒烟，并在 [README.md](README.md) 更新基线 tag 与改动账本。
