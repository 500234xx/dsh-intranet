---
name: skill-pdf-toolkit
description: "将 PDF 中的数据表格无损提取为 Excel (.xlsx)，或按页码拆分、合并 PDF 文档。"
---

# PDF 表格提取与拆并工具箱（确定性脚本）

处理 `.pdf` 表格提取、拆页或合并任务时，直接调用本技能内置脚本：

```bash
# 1. 检查 PDF 页数与文字层情况
python3 ~/.dsh/skills/skill-pdf-toolkit/scripts/pdf_toolkit.py inspect --input "<文件.pdf>"

# 2. 提取 PDF 表格为 Excel 工作簿（可选 --pages 1-5）
python3 ~/.dsh/skills/skill-pdf-toolkit/scripts/pdf_toolkit.py extract-tables --input "<文件.pdf>" --out "<输出表.xlsx>"

# 3. 按页码范围拆分 PDF
python3 ~/.dsh/skills/skill-pdf-toolkit/scripts/pdf_toolkit.py split --input "<文件.pdf>" --ranges "1-3,4-6" --out-dir "<输出目录>"

# 4. 合并多份 PDF
python3 ~/.dsh/skills/skill-pdf-toolkit/scripts/pdf_toolkit.py merge --inputs a.pdf b.pdf --out "<合并结果.pdf>"
```
