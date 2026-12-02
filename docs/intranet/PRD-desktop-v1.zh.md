# PRD：DSH 内网桌面版（Windows）v1

[English](PRD-desktop-v1.md) | 中文

日期：2026-11-13　负责人：junlin　上游：deepseek-ai/deepseek-harness master（@deepseek-ai/dsh 0.2.2-rc.2，MIT）

## 1. 目标
在私有仓库 500234xx/dsh-intranet 里维护一个跟上游走的内网版，产出一个 Windows 安装包。这个安装包在断网的内网里能直接启动，只连内网模型，不向 DeepSeek 或任何公网地址发请求。

用不到的功能要从代码和安装包里删掉，不能只靠配置藏起来。改动尽量集中在少数文件，方便以后合并上游。

## 2. 范围（v1）
### 2.1 删除
| 类别 | 内容 |
|---|---|
| 欢迎页里的 DeepSeek 内容 | 欢迎页本身保留，改造成内网配置页（见 2.2）。删掉其中的 DeepSeek 登录和官方 API Key 入口 |
| 账号检查 | 桌面启动必查 DeepSeek 账号（welcome-backend.ts 约 125 行）。改代码让启动和欢迎页都不再依赖 deepseek-account |
| DeepSeek 模型 | llm-deepseek、llm-deepseek-account、deepseek-llm-api-extensions、deepseek-account |
| 账号界面 | ui-settings-account、ui-account-notifications |
| 上报与遥测 | session-log-deepseek、plugin-package-inventory-deepseek、session-telemetry-otel（默认发往 dsh-otel-collector.deepseeksvc.com）、desktop-product-telemetry、product-analytics，以及 Electron 壳里的崩溃和操作报告 |
| 消息反馈 | message-feedback、ui-message-feedback |
| 公网搜索 | web-search-deepseek、web-deepseek-api；web 条目只保留 fetchProvider: http |
| 自动更新 | electron-updater 和强制更新策略 |

### 2.2 内网配置页（由欢迎页改造，2026-11-13 junlin 改需求）
- 不预置 API 地址和 Key。
- 页面上只有三个输入框（2026-11-13 junlin 定）：模型名（预填 `qwen38-27b`，可改）、API 地址（例如 `http://<ip>:19000/lmp-cloud-ias-server/api/llm`，DSH 会自动补 `/chat/completions`）和 Key。Key 就是 `Authorization` 头的完整值，要不要带 `Bearer ` 由用户自己写，程序原样发出、不加前缀。已实测：provider 的 `headers.Authorization` 会原样发出，并覆盖默认的 Bearer 头。
- 填完后写入自定义 provider `intranet`（api: `openai-completions`）并设为默认模型（agent-default-model），然后进主界面。以后在设置里也能改这三项。
- Key 只存在用户本机的 DSH 配置或凭据里，绝不进仓库。
- 显示条件改为：没有配好内网 provider（模型名、地址、Key 任一为空）时显示。不再看 DeepSeek 登录状态，也不再看 apiKeyEnv。
- 模型参数默认 contextWindow 200000、maxTokens 100000，配置页不显示，设置里能改。
- 预确认网页端欢迎提示：ui-settings-general.welcomeNoticeVersion，ui-settings-models.credentialOnboarding: false。
- 不再需要 @dsh-audit/llm-endpoint-provider。

### 2.3 预留
- 审计插件在另一个仓库维护，这里不改。只需在文档里写清在内网版里怎么安装外部插件（本地包或离线 tgz），并确认插件管理器保留着。

### 2.4 不做（v1）
- 网页版（第二天另做）。
- 代码签名（安装包没有官方签名，junlin 已知情）。
- 删除“不确定”清单里的条目：ui-brand-official、harness-dev-context、client-hmr、ui-sidebar-browser、session-title-llm、mcp-manager、office-kit/skill-office。v1 先保留。
- 受保护插件一律不动：plugin-manager、api-gateway、host-webserver、client-modules、client-connection、api-remotes、api-remote-access、typert-registry、tools、hmr、timer 等（见 PROTECTED_PLUGINS）。
- 额外的安全治理、审批流、多租户等，不加。

## 3. 验收标准
1. Windows 安装包由 CI（GitHub Actions windows runner）构建，作为 artifact 可下载。
2. 首次启动显示内网配置页，只有模型名、API 地址、Key 三个输入框，没有 DeepSeek 登录和官方 Key 入口。填完进主界面；再次启动直接进主界面；在设置里能改这三项。
3. 断网（或只能访问内网）时能正常启动，不报致命错误。
4. 用假 Key 加本地模拟服务测试：能正常聊天，请求发到 `<地址>/chat/completions`，Authorization 头的值和用户填的完全一致（填 `Bearer x` 就发 `Bearer x`，填 `x` 就发 `x`）。
5. 被删的插件既不出现在打包产物里，也不在运行时清单里。被删的 UI（账号、反馈、自动更新提示）不出现。
6. 运行时不向 deepseeksvc.com、deepseek.com、otel 收集器、更新服务器等任何公网地址发请求。测试里要有一条能自动跑的外连断言（例如扫描构建产物和配置里的公网域名，或用拦截网络的启动冒烟测试）。
7. 上游现有测试在被改动的范围内全部通过，或给出说明。新加的行为都有测试（TDD）。
8. 仓库里没有任何 Key、token 或内网真实 IP。
9. 文档 `docs/intranet/README.md` 讲清楚：改了哪些文件、怎么合并上游、怎么配置模型和 Bearer、怎么装审计插件、怎么构建安装包。

## 4. 参考资料
NOTES-插件条目与鉴权.md、provider.yml、disable.yml、dump-web.yml（web profile 下的实测配置），以及截图。
