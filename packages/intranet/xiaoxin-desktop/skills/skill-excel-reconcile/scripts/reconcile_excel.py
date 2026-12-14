#!/usr/bin/env python3
"""确定性 Excel / CSV 双表主键对账与数据异常稽核脚本。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
import pandas as pd

FORMULA_ERRORS = {"#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NUM!", "#NULL!"}


def _read_table(path_str: str, sheet: str | None = None) -> pd.DataFrame:
    p = Path(path_str)
    if not p.exists():
        raise FileNotFoundError(f"未找到表格文件: {p}")
    ext = p.suffix.lower()
    if ext in (".csv", ".tsv"):
        sep = "\t" if ext == ".tsv" else ","
        return pd.read_csv(p, sep=sep, dtype=object)
    return pd.read_excel(p, sheet_name=sheet or 0, dtype=object)


def _to_float(val) -> float | None:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return None
    s = str(val).strip().replace(",", "").replace("¥", "").replace("￥", "")
    if not s or s.endswith("%"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def reconcile(old_path: str, new_path: str, key_cols: list[str], tol: float, out_xlsx: str | None) -> dict:
    df_old = _read_table(old_path).fillna("")
    df_new = _read_table(new_path).fillna("")

    common_cols = [c for c in df_new.columns if c in set(df_old.columns)]
    if not common_cols:
        raise ValueError("新旧两表不存在同名列，请检查表头")

    if not key_cols:
        key_cols = [common_cols[0]]
    for k in key_cols:
        if k not in df_old.columns or k not in df_new.columns:
            raise ValueError(f"主键列 {k!r} 在两表中不完整，可选公共列: {common_cols}")

    def _make_key(row) -> str:
        return " | ".join(str(row[k]).strip() for k in key_cols)

    df_old = df_old.copy()
    df_new = df_new.copy()
    df_old["__rk__"] = df_old.apply(_make_key, axis=1)
    df_new["__rk__"] = df_new.apply(_make_key, axis=1)

    dup_old = df_old[df_old["__rk__"].duplicated(keep=False) & (df_old["__rk__"] != "")]["__rk__"].unique().tolist()
    dup_new = df_new[df_new["__rk__"].duplicated(keep=False) & (df_new["__rk__"] != "")]["__rk__"].unique().tolist()

    old_map = {r["__rk__"]: r for _, r in df_old.drop_duplicates("__rk__", keep="last").iterrows() if r["__rk__"]}
    new_map = {r["__rk__"]: r for _, r in df_new.drop_duplicates("__rk__", keep="last").iterrows() if r["__rk__"]}

    added_keys = [k for k in new_map if k not in old_map]
    removed_keys = [k for k in old_map if k not in new_map]
    shared_keys = [k for k in new_map if k in old_map]

    value_cols = [c for c in common_cols if c not in key_cols]
    diffs: list[dict] = []
    for k in shared_keys:
        ro, rn = old_map[k], new_map[k]
        for col in value_cols:
            vo, vn = str(ro[col]).strip(), str(rn[col]).strip()
            if vo == vn:
                continue
            fo, fn = _to_float(vo), _to_float(vn)
            if fo is not None and fn is not None:
                delta = round(fn - fo, 6)
                if abs(delta) <= tol:
                    continue
                diffs.append({"主键": k, "列名": col, "旧值": fo, "新值": fn, "差额": delta})
            else:
                diffs.append({"主键": k, "列名": col, "旧值": vo, "新值": vn, "差额": ""})

    anomalies: list[dict] = []
    for r_idx, row in df_new.iterrows():
        rk = row["__rk__"] or f"第{r_idx + 2}行(空主键)"
        if not row["__rk__"]:
            anomalies.append({"行号": int(r_idx) + 2, "主键": rk, "列名": ",".join(key_cols), "异常类型": "主键为空"})
        for col in df_new.columns:
            if col == "__rk__":
                continue
            sval = str(row[col]).strip()
            if sval.upper() in FORMULA_ERRORS:
                anomalies.append({"行号": int(r_idx) + 2, "主键": rk, "列名": col, "异常类型": f"公式错误({sval})"})

    for dk in dup_new:
        anomalies.append({"行号": "-", "主键": dk, "列名": ",".join(key_cols), "异常类型": "新表主键重复"})
    for dk in dup_old:
        anomalies.append({"行号": "-", "主键": dk, "列名": ",".join(key_cols), "异常类型": "旧表主键重复"})

    report = {
        "主键列": key_cols,
        "旧表总行数": int(len(df_old)),
        "新表总行数": int(len(df_new)),
        "新增行数": len(added_keys),
        "减少行数": len(removed_keys),
        "字段变动条数": len(diffs),
        "异常告警条数": len(anomalies),
    }

    if out_xlsx:
        wb = openpyxl.Workbook()
        hdr_fill = PatternFill("solid", fgColor="006B5B")
        hdr_font = Font(color="FFFFFF", bold=True)
        warn_fill = PatternFill("solid", fgColor="FFF4E5")
        add_fill = PatternFill("solid", fgColor="E6F4EA")
        del_fill = PatternFill("solid", fgColor="FCE8E6")

        def _write_sheet(ws, headers: list[str], rows: list[list], row_fill=None):
            ws.append(headers)
            for cell in ws[1]:
                cell.fill = hdr_fill
                cell.font = hdr_font
                cell.alignment = Alignment(horizontal="center")
            for r in rows:
                ws.append(r)
                if row_fill:
                    for c in ws[ws.max_row]:
                        c.fill = row_fill

        ws0 = wb.active
        ws0.title = "对账总览"
        _write_sheet(ws0, ["核查指标", "统计结果"], [[k, str(v)] for k, v in report.items()])

        ws_diff = wb.create_sheet("字段差异明细")
        _write_sheet(
            ws_diff,
            ["主键", "列名", "旧值", "新值", "数值差额(新-旧)"],
            [[d["主键"], d["列名"], d["旧值"], d["新值"], d["差额"]] for d in diffs],
            warn_fill,
        )

        ws_add = wb.create_sheet("新增记录")
        clean_new_cols = [c for c in df_new.columns if c != "__rk__"]
        _write_sheet(
            ws_add,
            clean_new_cols,
            [[new_map[k][c] for c in clean_new_cols] for k in added_keys],
            add_fill,
        )

        ws_del = wb.create_sheet("减少记录")
        clean_old_cols = [c for c in df_old.columns if c != "__rk__"]
        _write_sheet(
            ws_del,
            clean_old_cols,
            [[old_map[k][c] for c in clean_old_cols] for k in removed_keys],
            del_fill,
        )

        ws_err = wb.create_sheet("异常与重复项")
        _write_sheet(
            ws_err,
            ["行号", "主键", "列名", "异常类型"],
            [[a["行号"], a["主键"], a["列名"], a["异常类型"]] for a in anomalies],
            del_fill,
        )

        out_p = Path(out_xlsx)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        wb.save(out_p)
        report["输出工作簿"] = str(out_p)

    return {"summary": report, "diffs": diffs[:80], "anomalies": anomalies[:50]}


def main() -> None:
    ap = argparse.ArgumentParser(description="Excel / CSV 双表主键对账与异常稽核")
    ap.add_argument("--old", required=True, help="旧版基准表路径 (.xlsx / .csv)")
    ap.add_argument("--new", required=True, help="新版待核对表路径 (.xlsx / .csv)")
    ap.add_argument("--key", default="", help="主键列名（多列用英文逗号分隔，默认取首列）")
    ap.add_argument("--tolerance", type=float, default=0.005, help="数值比对容差（默认 0.005）")
    ap.add_argument("--out", default="", help="输出差异高亮 Excel 路径 (.xlsx)")
    args = ap.parse_args()
    keys = [k.strip() for k in args.key.split(",") if k.strip()]
    res = reconcile(args.old, args.new, keys, args.tolerance, args.out or None)
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"对账执行失败: {exc}", file=sys.stderr)
        sys.exit(1)
