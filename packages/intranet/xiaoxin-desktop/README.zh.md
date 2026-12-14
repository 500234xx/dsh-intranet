---
description: "渝电小信桌面极客版内网扩展包。提供本地 127.0.0.1 回环桥（支持 5 要素内网直连大模型与可选单向 Web 底座拉取）、离线通用预设与技能、纯本机 SQLite 个人记忆、双源桌面工具箱、语音与知识库桥接及青衡品牌。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-intranet-desktop

[English](README.md) | 中文

## 概述

渝电小信桌面极客版内网扩展包。提供本地 `127.0.0.1:18935` 回环桥（支持 5 要素内网直连大模型与可选单向 Web 底座拉取）、离线通用预设、9 项纯离线技能、纯本机 SQLite 个人记忆、双源桌面工具箱、语音与知识库桥接及青衡品牌。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

```yaml
- id: xiaoxin-desktop
  name: '@deepseek-ai/dsh-intranet-desktop'
  config:
    loopbackPort: 18935
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `loopbackPort` | `18935` | 首选 `127.0.0.1` 回环监听端口（支持 `DSH_OPEN_LOOPBACK_PORT` 覆写；`EADDRINUSE` 自动回退 `:0`） |

本包将 `cordis.patch.yml` 与 `presets/{writing,slides,data}.patch.yml` 挂载至桌面 `web` profile，向 Host 环境与 `ctx.shellEnv` 导出 `DSH_OPEN_API_URL` 及 `DSH_SPEECH_TRANSCRIBE_URL`，在 `ctx.connection.fetch` 挂载 `/api/xiaoxin-desktop/*` 接口，并在保留上游原生 `Settings -> Models` 的前提下新增三项设置页（「内网模型与服务」、「桌面工具箱」、「个人记忆」）。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

[index.ts](src/index.ts) 在 `ctx.effect()` 内启动 [XiaoxinLoopbackBridge](src/loopback-bridge.ts)，调用 [installBundledSkills](src/skills-installer.ts) 幂等释放内置技能至 `$DSH_HOME/skills/`，经 [XiaoxinConfigStore](src/config-store.ts) 将 5 要素内网模型与可选单向 `xiaoxin-cloud` 档位同步至 `llm-pi-ai`，由 [LocalMemoryStore](src/memory-store.ts) 提供本机 `.dsh-meow/memory.db` CRUD，由 [XiaoxinToolboxService](src/toolbox-service.ts) 管理离线技能/MCP/预设/插件与可选底座目录拉取，通过 [speech-provider.ts](src/speech-provider.ts) 和 [kb-tools.ts](src/kb-tools.ts) 桥接回环网关，并由 [branding.ts](src/branding.ts) 注入青衡样式与品牌徽标。前端入口 [client/index.ts](src/client/index.ts) 注册 `settings.section` 与 `sidebar.brand.*` 插槽，全部文案归口 [client/locales.ts](src/client/locales.ts)。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [内网桌面版维护手册](../../../docs/intranet/README.md) — 内网全景架构、5 要素模型指南与 Windows 打包说明。
- [ADR 0001](../../../docs/intranet/adr/0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md) — 单向云端拉取与 `127.0.0.1:18935` 本地回环桥决策。
- [Cordis](../../../docs/cordis-primer.zh.md) — 插件配置与生命周期。

<a id="model-experience"></a>
## 模型体验

### 企业知识库工具（`xiaoxin_kb_spaces` 与 `xiaoxin_kb_search`）

#### 模型看到什么

模型会看到两项并发安全的工具声明（`xiaoxin_kb_spaces` 与 `xiaoxin_kb_search`），其 JSON 返回体直接透传本地 `127.0.0.1` 回环开放网关的企业知识库检索结果或明确的 HTTP `503` 未配置引导信息。

#### Token 影响

两项工具共计增加约 120 tokens 的精简工具定义，且仅在模型主动调用时返回受控长度的 JSON 工具结果。

#### KV Cache 影响

工具注册、内置技能释放与模型路由同步仅在启动或用户显式保存配置时触发，活跃会话期间提示词前缀保持稳定。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- 本地回环开放网关能力（`ocr`、`speech`、`doc`、`kb`）依赖可选连接的渝电小信 Web 底座或本机单点服务配置；未配置时 Fail-Loud 返回明确中文 HTTP `503`，不做静默兜底。
- Windows 物理机 NSIS 安装器实测、真实内网大模型联调及第三方离线插件包联合加载详见 [未验证边界台账](../../../docs/intranet/README.md)。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

所有内网桌面增量能力均收口于本包以最小化上游合并冲突面，严禁为内网专属行为修改 `packages/llm/llm-pi-ai/` 或 `packages/core/`。

</details>
