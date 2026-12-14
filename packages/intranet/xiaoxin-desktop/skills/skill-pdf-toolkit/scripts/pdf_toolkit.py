#!/usr/bin/env python3
"""PDF 表格无损提取（转 Excel）、结构探查与按页拆分/合并确定性脚本。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import openpyxl
import pdfplumber
from pypdf import PdfReader, PdfWriter


def parse_page_spec(spec: str, total_pages: int) -> list[int]:
    if not spec.strip():
        return list(range(1, total_pages + 1))
    pages: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            s_str, e_str = part.split("-", 1)
            s, e = max(1, int(s_str)), min(total_pages, int(e_str))
            pages.extend(range(s, e + 1))
        else:
            p = int(part)
            if 1 <= p <= total_pages:
                pages.append(p)
    return sorted(set(pages))


def cmd_inspect(pdf_path: str) -> dict:
    reader = PdfReader(pdf_path)
    total = len(reader.pages)
    sample_chars = 0
    for idx in range(min(total, 5)):
        sample_chars += len((reader.pages[idx].extract_text() or "").strip())
    return {
        "文件": pdf_path,
        "总页数": total,
        "元数据": {k.lstrip("/"): str(v) for k, v in (reader.metadata or {}).items() if v},
        "前5页可提取字符数": sample_chars,
        "类型判断": "原生文字层 PDF" if sample_chars > 30 else "疑似扫描图片版 PDF（文字层极少）",
    }


def cmd_extract_tables(pdf_path: str, out_xlsx: str, pages_spec: str) -> dict:
    wb = openpyxl.Workbook()
    default_ws = wb.active
    extracted_count = 0
    with pdfplumber.open(pdf_path) as pdf:
        target_pages = parse_page_spec(pages_spec, len(pdf.pages))
        for pno in target_pages:
            page = pdf.pages[pno - 1]
            tables = page.extract_tables() or []
            for t_idx, tbl in enumerate(tables, 1):
                cleaned = [[("" if c is None else str(c).strip()) for c in row] for row in tbl if row]
                if not cleaned:
                    continue
                extracted_count += 1
                ws = default_ws if extracted_count == 1 else wb.create_sheet()
                ws.title = f"P{pno}_表{t_idx}"[:31]
                for r in cleaned:
                    ws.append(r)
    if extracted_count == 0:
        default_ws.title = "未检出线框表格"
        default_ws.append(["提示：指定页码范围内未检测到结构化表格"])
    out_p = Path(out_xlsx)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_p)
    return {"输入文件": pdf_path, "提取表格数": extracted_count, "输出Excel": str(out_p)}


def cmd_split(pdf_path: str, ranges_spec: str, out_dir: str) -> dict:
    reader = PdfReader(pdf_path)
    total = len(reader.pages)
    out_root = Path(out_dir)
    out_root.mkdir(parents=True, exist_ok=True)
    stem = Path(pdf_path).stem
    outputs: list[str] = []
    for seg in [s.strip() for s in ranges_spec.split(",") if s.strip()]:
        pages = parse_page_spec(seg, total)
        if not pages:
            continue
        writer = PdfWriter()
        for pno in pages:
            writer.add_page(reader.pages[pno - 1])
        dest = out_root / f"{stem}_p{seg.replace('-', '_')}.pdf"
        with dest.open("wb") as f:
            writer.write(f)
        outputs.append(str(dest))
    return {"总页数": total, "拆分生成文件": outputs}


def cmd_merge(inputs: list[str], out_pdf: str) -> dict:
    writer = PdfWriter()
    total_pages = 0
    for ip in inputs:
        reader = PdfReader(ip)
        for page in reader.pages:
            writer.add_page(page)
            total_pages += 1
    out_p = Path(out_pdf)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    with out_p.open("wb") as f:
        writer.write(f)
    return {"合并源文件数": len(inputs), "合并后总页数": total_pages, "输出PDF": str(out_p)}


def main() -> None:
    ap = argparse.ArgumentParser(description="PDF 表格提取与拆并工具箱")
    sub = ap.add_subparsers(dest="subcmd", required=True)

    p_ins = sub.add_parser("inspect")
    p_ins.add_argument("--input", required=True)

    p_ext = sub.add_parser("extract-tables")
    p_ext.add_argument("--input", required=True)
    p_ext.add_argument("--out", required=True)
    p_ext.add_argument("--pages", default="")

    p_spl = sub.add_parser("split")
    p_spl.add_argument("--input", required=True)
    p_spl.add_argument("--ranges", required=True, help="例如 1-3,4-8")
    p_spl.add_argument("--out-dir", required=True)

    p_mrg = sub.add_parser("merge")
    p_mrg.add_argument("--inputs", nargs="+", required=True)
    p_mrg.add_argument("--out", required=True)

    args = ap.parse_args()
    if args.subcmd == "inspect":
        res = cmd_inspect(args.input)
    elif args.subcmd == "extract-tables":
        res = cmd_extract_tables(args.input, args.out, args.pages)
    elif args.subcmd == "split":
        res = cmd_split(args.input, args.ranges, args.out_dir)
    else:
        res = cmd_merge(args.inputs, args.out)
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"PDF 工具执行失败: {exc}", file=sys.stderr)
        sys.exit(1)
