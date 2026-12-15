---
status: Accepted
date: 2026-12-14
---

# ADR 0001：渝电小信桌面极客版单向拉取云端、本地 18935 双用途回环桥与 Univer 装配取舍

## 背景

企业内网已投产多用户 Web 平台底座 `dsh-web-intranet`（「渝电小信」，面向全体普通员工），但重度研发、运维与审计人员仍需运行在本机 Windows 终端的桌面极客版 `dsh-intranet`（基于上游 `deepseek-ai/deepseek-harness` tag `dsh-v0.2.2-rc.2`），既要 100% 保留桌面原生 CUA、终端、本地浏览器、多工作区、`stdio` MCP 与原生模型配置，又要实现断网可用、Web 同款 5 要素内网模型直连、开箱即用通用办公能力，并能按需复用 Web 底座算力与开放网关，同时控制与上游及 Web 底座的耦合成本。

## 决策

1. **严守「桌面主动单向拉云端，云端零反向感知桌面」边界**：所有桌面端与 `dsh-web-intranet` 的联动均由桌面进程主动发起出站 HTTP(S) 请求（用户可选填写底座地址与 `ak-*` 密钥），云端绝不反向连接桌面、不维护桌面设备心跳或全员推广管理台，未配置云端底座时桌面端 100% 纯单机运行无任何报错或后台轮询。
2. **新增独立工作区包与本地 `127.0.0.1:18935` 双用途回环桥**：全部内网新增能力收敛在独立包 `packages/intranet/xiaoxin-desktop/`（`@deepseek-ai/dsh-intranet-desktop`），通过 `PROFILE_TEMPLATES.web` 尾部挂载，避免侵入上游 `packages/llm/llm-pi-ai` 等高频演进核心；宿主内置仅绑定本机回环的 `127.0.0.1:18935` 服务（支持 `DSH_OPEN_LOOPBACK_PORT` 覆写及端口冲突自动回退 `:0` 并导出真实 `DSH_OPEN_API_URL`），同时承接 `/local-llm/<nodeId>/*`（5 要素精确完整路径转发、原样 `Authorization`/自定义 Header、`extra_body` 合并、`max_tokens=1` 直探测活）与 `/api/open/v1/*`（单向转发至 Web 底座或本机单点 OCR/ASR/文档转换/知识库服务，未配置显式返回 HTTP `503` 中文错误）。
3. **显式隔离审计等垂直业务，并通过可选开关装配 `dsh-univer-office@0.6.2`**：垂直业务插件（如 `dsh-audit-plugin`）绝不合入本仓，在桌面端纯本地执行（敏感被审资料不出本机硬盘）并天然复用本地 `127.0.0.1:18935` 桥按需拉取 OCR 与文档转换；离线预装脚本将 `dsh-univer-office@0.6.2` 设为显式可选装配项（装配时关闭上游 `office-kit` 避免冲突，未提供离线包时平滑保留上游 `office-kit` 并明确留痕），并在此正式登记 `dsh-univer-office@0.6.2` 商业许可存在 `2027-02-03` 到期检查的风险，后续与 Web 底座同步切换至纯开源替代方案。

## 放弃的替代方案

- **放弃「云端反向管控桌面 / Web 壳托管桌面端」**：该方案需要反向隧道、设备注册表与全员推广运维面，显著扩大安全攻击面与跨仓耦合，且与桌面版仅面向极客用户的定位背道而驰。
- **放弃「直接深度魔改上游 `packages/llm/llm-pi-ai` 与多个 `ui-settings-*` 包」**：直接侵入上游核心包会导致每次合并上游发布 tag 出现大面积代码冲突，且无法统一承接本地技能与审计插件共用的 `/api/open/v1/*` 回环协议。
- **放弃「在桌面端重复引入第二套多租户/PostgreSQL/ISC_SSO 架构」**：桌面端属单人本地可信终端，引入服务端多租户组件会带来冗余运维成本并破坏断网即用体验。

## 影响与验证

- **正面影响**：上游文件改动面收敛至极少数装配清单与 Electron 壳入口；`dsh-web-intranet` 零反向改造即可被桌面端复用；`dsh-audit-plugin` 零修改即可通过 `DSH_OPEN_API_URL` 衔接桌面回环桥；普通极客完全离线也可开箱即用全部通用能力。
- **已知权衡与约束**：端口 `18935` 冲突时依赖动态端口回退与子进程环境变量传递；`dsh-univer-office@0.6.2` 须在 `2027-02-03` 前跟踪替换计划。
- **验证方式**：通过 `packages/intranet/xiaoxin-desktop/` 针对 `/local-llm/*` 与 `/api/open/v1/*` 的本地 mock 集成单测、自动化零公网外连断言测试 `apps/desktop/tests/intranet-egress.spec.ts` 及 `python3 tools/intranet-check.py --strict` 持续守门。
