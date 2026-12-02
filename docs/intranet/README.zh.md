# 内网 Windows 桌面版

[English](README.md) | 中文

这份说明对应 [PRD-desktop-v1.md](PRD-desktop-v1.zh.md)。安装包只连用户填写的内网模型，不登录 DeepSeek，也不向 `deepseek.com`、`deepseeksvc.com`、otel 收集器或更新服务器发请求。

上游仍是 deepseek-ai/deepseek-harness（`@deepseek-ai/dsh` 0.2.2-rc.2）。被去掉的插件源码留在仓库里，删除发生在 desktop profile 的组合结果和安装副本上，这样以后合并上游时不必在每个插件目录里解冲突。

## 改过的文件

| 文件 | 作用 |
|---|---|
| `packages/boot/app-boot/src/intranet-desktop.ts` | 删除名单、配置页写入的 provider、补丁清理、安装包目录删除和公网主机名擦除 |
| `packages/boot/app-boot/src/compatibility-preflight.ts` | 仅当 profile 名是 `desktop` 时，从运行时清单删掉禁用插件，并把 `web` 收成 `fetchProvider: http` |
| `packages/boot/app-boot/tests/intranet-desktop.spec.ts` | 清单、默认补丁、公网主机名和外连断言 |
| `apps/desktop/src/project-manager.ts` | 首次创建 desktop profile 时写入欢迎提示预确认、`credentialOnboarding: false` 和 `web.fetchProvider: http` |
| `apps/desktop/src/welcome-api.ts` | 配置页只保留模型名、API 地址、Key |
| `apps/desktop/src/welcome-backend.ts` | 写入 provider `intranet` 和默认模型；不再调用 `deepseek-account` |
| `apps/desktop/src/welcome-window.ts` | 配置窗口的 IPC |
| `apps/desktop/src/preload-welcome.ts` | 渲染进程桥 |
| `apps/desktop/src/client/WelcomePage.tsx` | 三个输入框 |
| `apps/desktop/src/locale.ts` | 配置页文案 |
| `apps/desktop/renderer/welcome.css` | 三个输入框的间距 |
| `apps/desktop/src/main.ts` | 启动不再等账号；检查更新菜单不显示 |
| `apps/desktop/src/update-coordinator.ts` | 默认更新器不加载 `electron-updater`，也不访问更新服务器 |
| `apps/desktop/package.json` | `electron-updater` 改为开发依赖，不进安装包 |
| `apps/desktop-host/package.json` | `dsh-deepseek-account` 改为开发依赖，不进 Host 运行时 |
| `apps/desktop/scripts/intranet-artifact.mjs` | 检查实际 ASAR 和解包文件，拒绝禁用包及公网主机名，写出扫描报告 |
| `packages/client/ui-settings-models/src/client/ProviderEditor.tsx` | 内网 Key 写入 Authorization，留空保留，不创建 API Key 引用 |
| `apps/desktop/scripts/electron-builder-config.mjs` | 打包前清理安装副本，并排除禁用包；unsigned 安装包不再嵌入强制更新策略 |
| `apps/desktop/scripts/desktop-package-environment.mjs`、`desktop-package-environment.d.mts` | 新增 `localWindowsPackageEnvironment`：unsigned Windows 打包用本地默认环境，不读 `.env.windows`；unsigned 打包一律不解析强制更新策略 |
| `apps/desktop/scripts/package-target.ts` | `--unsigned` 时两个平台都走本地默认环境 |
| `apps/desktop/tests/intranet-authorization.spec.ts` | 本地模拟服务断言 Authorization 原样发出 |
| `apps/desktop/tests/desktop-package-environment.spec.ts`、`installer-packaging.spec.ts` | Windows 本地默认环境、unsigned 免 policy、安装包元数据不含策略 |
| `apps/desktop/tests/welcome-*.spec.ts`、`welcome-flow.e2e.ts`、`welcome-renderer.client.spec.tsx`、`main-startup.spec.ts` | 跟上配置页和菜单 |
| `.github/workflows/intranet-windows-installer.yml` | 未签名 Windows 安装包 |
| `.github/workflows/` 里原先会在 PR 或 master 上自动跑的上游工作流 | 增加路径过滤，只有出现 `.github/run-upstream-ci` 时才跑 |

没改受保护插件，也没改 PRD 里的不确定清单：`ui-brand-official`、`harness-dev-context`、`client-hmr`、`ui-sidebar-browser`、`session-title-llm`、`mcp-manager`、`office-kit`、`skill-office`。插件管理器还在。

本地崩溃诊断文件仍然写在本机，不上传。操作记录同样只附加在本机诊断文件上。

## 合并上游

1. 把上游 `master` 合进来。冲突应集中在上表这些文件，不要到被禁用插件的源码目录里找。
2. 若上游改了 `cordis.patch.yml` 的插件 id，对照 `INTRANET_REMOVED_ENTRY_IDS` 和 `INTRANET_REMOVED_PACKAGES` 增删。
3. 跑 `packages/boot/app-boot/tests/intranet-desktop.spec.ts`。它会重写当前的 base / web-app 补丁并断言公网主机名和禁用 id 不在结果里。
4. 不要把 `.github/run-upstream-ci` 加进来，除非确实要在这台 fork 上跑上游全量 CI。

## 配置模型

首次启动，intranet provider 的模型名、地址、Key 任一为空时出现配置页。模型名预填 `qwen38-27b`，可以改。API 地址填到网关前缀，例如 `http://<主机>:19000/lmp-cloud-ias-server/api/llm`，程序自己补 `/chat/completions`。地址不要已经以 `/chat/completions` 结尾。

Key 是 `Authorization` 头的完整值。需要 `Bearer ` 时自己写上；程序不加前缀。填 `Bearer x` 就发 `Bearer x`，填 `x` 就发 `x`。

保存后写入自定义 provider `intranet`（`api: openai-completions`，`contextWindow: 200000`，`maxTokens: 100000`），并设为 `agent-default-model`。Key 只在本机 profile 的设置里，不进仓库。之后在设置的模型页可以改这三项，包括上下文长度和输出上限。API 密钥输入框写入完整的 Authorization 值（需要 Bearer 时自行带上），留空保留原值；应用后再获取模型列表。修改模型 ID 后，在聊天输入框的模型选择器里选择新模型。

网页端欢迎提示按 `ui-settings-general.welcomeNoticeVersion: 2026-09-28.1` 预确认，`ui-settings-models.credentialOnboarding` 为 false。

## 安装外部审计插件

插件管理器保留着。审计插件在另一个仓库维护，这里不改它。

1. 完全退出桌面程序。
2. 在本机 desktop profile 里安装离线包（默认目录是 `%USERPROFILE%\.dsh\profiles\desktop`）：

```sh
dsh plugin --profile desktop add ./audit-plugin.tgz
```

`dsh plugin` 把参数交给该 profile 的 pnpm。本地目录同样用 pnpm 能接受的 `file:` 路径。装完后重新打开程序，在插件页启用该组合包。profile 还没被程序创建过时，先打开一次程序再退出，然后再执行上面的命令。

## 构建安装包

本机：

```sh
pnpm install
pnpm --dir apps/desktop run package:win:x64:unsigned
```

产物在 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`，文件名带 `-unsigned`。没有代码签名。unsigned 打包不读 `.env.windows`，用标准 appId `com.deepseek.harness`，不嵌入更新策略；压缩等公开参数可直接用环境变量（如 `DSH_DESKTOP_WINDOWS_COMPRESSION_LEVEL=1`）调整。

CI：`.github/workflows/intranet-windows-installer.yml` 在推送到 `cursor/intranet-desktop-v1-98bf` 时，以及手动 `workflow_dispatch` 时，用 `windows-latest` 构建同一条未签名命令，并把 exe 上传为 artifact `dsh-intranet-windows-unsigned`。

安装包在 `afterPack` 阶段扫描实际 `app.asar` 的 dsh 运行时、桌面壳脚本及配置，包括解包到 `app.asar.unpacked` 的文本，拒绝禁用包及 DeepSeek 公网主机名。扫描结果写入 `resources/intranet-verification.json` 并由 CI 单独上传；这项静态检查不代替 Windows 断网启动和聊天验收。CI 在打包前运行内网配置、Authorization、设置页和产物扫描的回归测试。
