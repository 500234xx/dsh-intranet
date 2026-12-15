# 内网架构决策记录（ADR）

本目录记录 `500234xx/dsh-intranet` 中难以逆转且存在真实取舍的内网架构决策，与上游 `.agents/notes/` 物理隔离以避免合并上游时发生目录冲突。

## 命名与元数据约定

- 文件命名：`0001-<kebab-case-slug>.md`，按四位序号单调递增。
- 每篇 ADR 顶部必须包含标准 YAML frontmatter（`status` 取值 `Proposed` / `Accepted` / `Amended` / `Superseded` / `Deprecated`，`date` 采用 `YYYY-MM-DD`），并遵循上游单物理行段落约定（`verify-md-wrap`）：

```yaml
---
status: Accepted
date: 2026-12-14
---
```

- 正文固定包含四节：`背景`、`决策`、`放弃的替代方案`、`影响与验证`。

## 决策索引

| 编号 | 决策 | 状态 | 日期 |
| --- | --- | --- | --- |
| [0001](0001-xiaoxin-desktop-unidirectional-pull-and-local-bridge.md) | 渝电小信桌面极客版单向拉取云端、本地 18935 双用途回环桥与 Univer 装配取舍 | Accepted | 2026-12-14 |
