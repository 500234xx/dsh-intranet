---
description: "Intranet geek desktop extension for Xiaoxin Desktop. Provides a loopback 127.0.0.1 bridge for five-element direct intranet LLMs and optional unidirectional Web hub pull, plus offline general presets, skills, local SQLite personal memory, dual-source toolbox, speech/KB wiring, and Qingheng branding."
kind: "package-bundle"
---

# @deepseek-ai/dsh-intranet-desktop

English | [中文](README.zh.md)

## Summary

Intranet geek desktop extension for Xiaoxin Desktop. Provides a loopback `127.0.0.1:18935` bridge for five-element direct intranet LLMs and optional unidirectional Web hub pull, plus offline general presets, nine pure-offline skills, local SQLite personal memory, a dual-source desktop toolbox, speech/KB bridges, and Qingheng branding.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

```yaml
- id: xiaoxin-desktop
  name: '@deepseek-ai/dsh-intranet-desktop'
  config:
    loopbackPort: 18935
```

| Field | Default | Meaning |
|---|---|---|
| `loopbackPort` | `18935` | Preferred `127.0.0.1` loopback port (`DSH_OPEN_LOOPBACK_PORT` overrides; falls back to `:0` on `EADDRINUSE`) |

The bundle appends `cordis.patch.yml` and `presets/{writing,slides,data}.patch.yml` to the Desktop `web` profile, exporting `DSH_OPEN_API_URL` and `DSH_SPEECH_TRANSCRIBE_URL` into the Host environment and `ctx.shellEnv`, while mounting `/api/xiaoxin-desktop/*` routes on `ctx.connection.fetch` and three Settings sections (`Intranet Models & Services`, `Desktop Toolbox`, `Personal Memory`) alongside upstream `Settings -> Models`.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[index.ts](src/index.ts) starts [XiaoxinLoopbackBridge](src/loopback-bridge.ts) inside `ctx.effect()`, runs [installBundledSkills](src/skills-installer.ts) idempotently into `$DSH_HOME/skills/`, syncs five-element intranet models and optional unidirectional `xiaoxin-cloud` tiers into `llm-pi-ai` through [XiaoxinConfigStore](src/config-store.ts), serves local `.dsh-meow/memory.db` CRUD via [LocalMemoryStore](src/memory-store.ts), manages offline skills/MCP/presets/plugins and optional outbound catalog pulls in [XiaoxinToolboxService](src/toolbox-service.ts), wires [speech-provider.ts](src/speech-provider.ts) and [kb-tools.ts](src/kb-tools.ts) to the loopback bridge, and injects Qingheng CSS and brand icons via [branding.ts](src/branding.ts). The browser half in [client/index.ts](src/client/index.ts) registers `settings.section` and `sidebar.brand.*` slots with locale-owned copy in [client/locales.ts](src/client/locales.ts).

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Intranet Maintenance Handbook](../../../docs/intranet/README.md) — End-to-end intranet architecture, five-element LLM guide, and Windows packaging.
- [ADR 0001](../../../docs/intranet/adr/0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md) — Unidirectional cloud pull and `127.0.0.1:18935` loopback bridge decision.
- [Cordis](../../../docs/cordis-primer.md) — Plugin configuration and lifecycle.

<a id="model-experience"></a>
## Model Experience

### Enterprise KB tools (`xiaoxin_kb_spaces` and `xiaoxin_kb_search`)

#### What the model sees

The model receives two concurrency-safe tool declarations (`xiaoxin_kb_spaces` and `xiaoxin_kb_search`) whose JSON responses forward either the enterprise knowledge base payload or an explicit HTTP `503` guidance payload from the local `127.0.0.1` loopback Open-Gateway bridge.

#### Token effect

Each tool adds one short tool schema (~120 tokens total) and bounded JSON tool results only when invoked by the model.

#### KV Cache effect

Tool registrations, bundled skill copies, and direct model syncs occur at startup or on explicit settings updates, keeping prompt prefixes stable within an active session.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Local loopback Open-Gateway capabilities (`ocr`, `speech`, `doc`, `kb`) require either an optional outbound Xiaoxin Web hub connection or a configured standalone intranet endpoint; unconfigured capabilities return explicit HTTP `503` guidance without silent fallback.
- Windows physical-machine NSIS installer verification, live intranet LLM connectivity, and external offline third-party plugin bundles are tracked in the [Honest Unverified Ledger](../../../docs/intranet/README.md).

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

All intranet desktop customizations stay isolated in this package to minimize upstream merge conflicts; never modify `packages/llm/llm-pi-ai/` or `packages/core/` for intranet-only behavior.

</details>
