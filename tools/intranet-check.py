#!/usr/bin/env python3
"""dsh-intranet 内网文档防漂移、敏感信息拦截、上游门禁兼容与 OpenSpec 强校验脚本（纯 Python 标准库）。

检查规则：
  I1  内网目录、openspec/ 与脚本零个人绝对路径、零私网 IP 字面量、零常见明文密钥/Token 残留
  I2  docs/intranet/**/*.md 与根 AGENTS.md 内相对 Markdown 链接目标全部存在
  I3  兼容上游文档门禁：单物理行段落（verify-md-wrap）、末尾单换行、无裸 commit hash、无禁止组织链接、无禁用词
  I4  AGENTS.md 词数在 scripts/doc-budgets.manifest.json 上限内，且 scripts/translation-pairing.manifest.json 排除 docs/intranet/
  I5  内网规范核心文档骨架齐全，docs/intranet/adr/00*.md（若有）具备合法 YAML frontmatter（status、date）
  I6  OpenSpec 活规格、配置、技能齐全且通过 openspec validate --all --strict --no-interactive（有 CLI 时）
  I7  内网运行时快检：Cordis inject 声明完备性、bundle patch YAML 合法性与零公网端点、核心 .mjs 语法校验与已构建包 ESM 导出冒烟
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote

REPO_ROOT = Path(__file__).resolve().parents[1]
INTRANET_DOCS_DIR = REPO_ROOT / "docs" / "intranet"
OPENSPEC_DIR = REPO_ROOT / "openspec"
TOOLS_DIR = REPO_ROOT / "tools"

REQUIRED_DOCS: tuple[str, ...] = (
    "docs/intranet/AGENTS.md",
    "docs/intranet/README.md",
    "docs/intranet/spec.md",
    "docs/intranet/engineering.md",
    "docs/intranet/review.md",
    "docs/intranet/adr/README.md",
)

PERSONAL_PATH_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("/Users/", re.compile(r"/Users/")),
    ("~/.codex/", re.compile(r"~/\.codex/")),
    (r"C:\Users\\", re.compile(r"(?<![A-Za-z0-9_])[Cc]:[\\/]Users[\\/]")),
    (r"D:\\", re.compile(r"(?<![A-Za-z0-9_])[Dd]:[\\/]")),
)

PRIVATE_IPV4_RE = re.compile(
    r"(?<![0-9.])(?:10(?:\.\d{1,3}){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2})(?![0-9.])"
)
SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("sk-key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b")),
    ("github-pat", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b")),
    ("private-key-pem", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
)

FORBIDDEN_TERM = "prove" + "nance"
DISALLOWED_ORG_URL = "github.com/" + "deepseek-" + "harness"
UNAVAILABLE_REPO = "deepseek-ai/" + "deepseek-harness-" + "sdk"
COMMIT_CANDIDATE_RE = re.compile(r"(?<![a-z0-9])(?=[\da-f]{0,39}[a-f])[\da-f]{7,40}(?![a-z0-9])", re.IGNORECASE)

FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})")
INLINE_CODE_RE = re.compile(r"(`+)(?:(?!\1).)*?\1")
MD_LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
ALLOWED_ADR_STATUSES: frozenset[str] = frozenset({"Proposed", "Accepted", "Amended", "Superseded", "Deprecated"})
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
YAML_KV_RE = re.compile(r"^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$")


def _rel(path: Path) -> str:
    return path.relative_to(REPO_ROOT).as_posix()


def _intranet_md_files() -> list[Path]:
    if not INTRANET_DOCS_DIR.exists():
        return []
    return sorted(INTRANET_DOCS_DIR.rglob("*.md"))


def _intranet_owned_files() -> list[Path]:
    files = list(_intranet_md_files())
    if OPENSPEC_DIR.exists():
        for p in sorted(OPENSPEC_DIR.rglob("*")):
            if p.is_file() and p.suffix in {".md", ".yaml", ".yml", ".json"}:
                files.append(p)
    if TOOLS_DIR.exists():
        for p in sorted(TOOLS_DIR.rglob("*")):
            if p.is_file() and p.suffix in {".py", ".mjs", ".ts", ".js", ".sh", ".md", ".yml", ".yaml", ".json"}:
                files.append(p)
    return files


def _iter_non_fence_lines(text: str) -> list[tuple[int, str]]:
    in_fence = False
    fence_char = ""
    fence_len = 0
    out: list[tuple[int, str]] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        m = FENCE_RE.match(line)
        if m:
            marker = m.group(1)
            if not in_fence:
                in_fence = True
                fence_char = marker[0]
                fence_len = len(marker)
                continue
            if marker[0] == fence_char and len(marker) >= fence_len and line.strip() == marker:
                in_fence = False
                continue
        if not in_fence:
            out.append((idx, line))
    return out


def _strip_frontmatter(lines: list[str]) -> tuple[int, list[str]]:
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                return i + 1, lines[i + 1 :]
    return 0, lines


def _check_single_line_paragraphs(path: Path, text: str) -> list[str]:
    """Approximate upstream verify-md-wrap for intranet docs."""
    errors: list[str] = []
    raw_lines = text.splitlines()
    offset, lines = _strip_frontmatter(raw_lines)
    in_fence = False
    fence_char = ""
    fence_len = 0
    prev_was_prose = False
    prev_line_no = 0
    for idx, line in enumerate(lines, start=offset + 1):
        m = FENCE_RE.match(line)
        if m:
            marker = m.group(1)
            if not in_fence:
                in_fence = True
                fence_char = marker[0]
                fence_len = len(marker)
                prev_was_prose = False
                continue
            if marker[0] == fence_char and len(marker) >= fence_len and line.strip() == marker:
                in_fence = False
                prev_was_prose = False
                continue
        if in_fence:
            continue
        stripped = line.strip()
        if not stripped:
            prev_was_prose = False
            continue
        is_structural = (
            stripped.startswith(("#", "|", "<!--", "<a ", ">"))
            or stripped in {"---", "***", "___"}
            or re.match(r"^(?:[-*+]|\d+\.)\s+", stripped) is not None
        )
        if is_structural:
            prev_was_prose = False
            continue
        if prev_was_prose:
            errors.append(f"I3 {_rel(path)}:{prev_line_no}: multi-line prose paragraph violates one-line-per-paragraph rule")
        prev_was_prose = True
        prev_line_no = idx
    return errors


def _resolve_git_commits(candidates: set[str]) -> set[str]:
    if not candidates:
        return set()
    proc = subprocess.run(
        ["git", "cat-file", "--batch-check=%(objecttype) %(objectname)"],
        cwd=str(REPO_ROOT),
        input="\n".join(sorted(candidates)) + "\n",
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        return set()
    matched: set[str] = set()
    for candidate, output_line in zip(sorted(candidates), proc.stdout.splitlines(), strict=False):
        if output_line.startswith("commit "):
            matched.add(candidate)
    return matched


def check_i1_secrets_and_paths() -> list[str]:
    errors: list[str] = []
    self_path = Path(__file__).resolve()
    for path in _intranet_owned_files():
        if path.resolve() == self_path:
            continue
        text = path.read_text(encoding="utf-8")
        for line_no, line in enumerate(text.splitlines(), start=1):
            for label, pat in PERSONAL_PATH_PATTERNS:
                if pat.search(line):
                    errors.append(f"I1 {_rel(path)}:{line_no}: personal absolute path ({label})")
            if PRIVATE_IPV4_RE.search(line):
                errors.append(f"I1 {_rel(path)}:{line_no}: private IPv4 literal found; use placeholder <ip>")
            for label, pat in SECRET_PATTERNS:
                if pat.search(line):
                    errors.append(f"I1 {_rel(path)}:{line_no}: potential secret token ({label})")
    return errors


def check_i2_relative_links() -> list[str]:
    errors: list[str] = []
    targets = [REPO_ROOT / "AGENTS.md", *_intranet_md_files()]
    for path in targets:
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        for line_no, line in _iter_non_fence_lines(text):
            cleaned = INLINE_CODE_RE.sub("", line)
            for match in MD_LINK_RE.finditer(cleaned):
                raw_url = match.group(1).strip()
                if not raw_url or raw_url.startswith(("#", "http://", "https://", "mailto:", "file://", "/")):
                    continue
                target_part = unquote(raw_url.split("#", 1)[0].split("?", 1)[0])
                if not target_part:
                    continue
                resolved = (path.parent / target_part).resolve()
                if not resolved.exists():
                    errors.append(f"I2 {_rel(path)}:{line_no}: broken relative link -> {raw_url}")
    return errors


def check_i3_upstream_doc_compat() -> list[str]:
    errors: list[str] = []
    owned = _intranet_owned_files()
    all_candidates: set[str] = set()
    file_texts: list[tuple[Path, str]] = []
    for path in owned:
        text = path.read_text(encoding="utf-8")
        file_texts.append((path, text))
        if not text.endswith("\n") or text.endswith("\n\n"):
            errors.append(f"I3 {_rel(path)}: file must end with exactly one trailing newline")
        for line_no, line in enumerate(text.splitlines(), start=1):
            if line.endswith((" ", "\t")):
                errors.append(f"I3 {_rel(path)}:{line_no}: trailing whitespace")
            lower = line.lower()
            if FORBIDDEN_TERM in lower:
                errors.append(f"I3 {_rel(path)}:{line_no}: forbidden upstream term found")
            if DISALLOWED_ORG_URL in lower:
                errors.append(f"I3 {_rel(path)}:{line_no}: disallowed organization URL found")
            if UNAVAILABLE_REPO in lower:
                errors.append(f"I3 {_rel(path)}:{line_no}: unavailable legacy repo reference found")
            for m in COMMIT_CANDIDATE_RE.finditer(line):
                all_candidates.add(m.group(0).lower())
        if path.suffix == ".md" and path.is_relative_to(INTRANET_DOCS_DIR):
            errors.extend(_check_single_line_paragraphs(path, text))

    commit_hits = _resolve_git_commits(all_candidates)
    if commit_hits:
        for path, text in file_texts:
            for line_no, line in enumerate(text.splitlines(), start=1):
                for m in COMMIT_CANDIDATE_RE.finditer(line):
                    if m.group(0).lower() in commit_hits:
                        errors.append(
                            f"I3 {_rel(path)}:{line_no}: commit hash '{m.group(0)}' forbidden by upstream verify-repository-references; use tag or PR/Issue number"
                        )
    return errors


def check_i4_manifests_and_budget() -> list[str]:
    errors: list[str] = []
    budgets_path = REPO_ROOT / "scripts" / "doc-budgets.manifest.json"
    if not budgets_path.is_file():
        errors.append("I4 scripts/doc-budgets.manifest.json missing")
    else:
        budgets = json.loads(budgets_path.read_text(encoding="utf-8"))
        agents_ceiling = budgets.get("AGENTS.md")
        agents_text = (REPO_ROOT / "AGENTS.md").read_text(encoding="utf-8")
        agents_words = len(agents_text.split())
        if not isinstance(agents_ceiling, int) or agents_ceiling <= 0:
            errors.append("I4 scripts/doc-budgets.manifest.json: invalid AGENTS.md ceiling")
        elif agents_words > agents_ceiling:
            errors.append(f"I4 AGENTS.md word count {agents_words} exceeds ceiling {agents_ceiling}")

    pairing_path = REPO_ROOT / "scripts" / "translation-pairing.manifest.json"
    if not pairing_path.is_file():
        errors.append("I4 scripts/translation-pairing.manifest.json missing")
    else:
        pairing = json.loads(pairing_path.read_text(encoding="utf-8"))
        excluded = pairing.get("excluded")
        if not isinstance(excluded, list) or "docs/intranet/" not in excluded:
            errors.append('I4 scripts/translation-pairing.manifest.json: excluded must contain "docs/intranet/"')
    return errors


def check_i5_skeleton_and_adrs() -> list[str]:
    errors: list[str] = []
    for rel_path in REQUIRED_DOCS:
        if not (REPO_ROOT / rel_path).is_file():
            errors.append(f"I5 missing required intranet doc: {rel_path}")
    adr_dir = INTRANET_DOCS_DIR / "adr"
    if adr_dir.is_dir():
        for adr in sorted(adr_dir.glob("00*.md")):
            lines = adr.read_text(encoding="utf-8").splitlines()
            if len(lines) < 4 or lines[0].strip() != "---":
                errors.append(f"I5 {_rel(adr)}: missing YAML frontmatter")
                continue
            meta: dict[str, str] = {}
            closed = False
            for line in lines[1:20]:
                if line.strip() == "---":
                    closed = True
                    break
                m = YAML_KV_RE.match(line.strip())
                if m:
                    meta[m.group(1)] = m.group(2).strip().strip("\"'")
            if not closed:
                errors.append(f"I5 {_rel(adr)}: unclosed YAML frontmatter")
                continue
            if meta.get("status") not in ALLOWED_ADR_STATUSES:
                errors.append(f"I5 {_rel(adr)}: invalid status {meta.get('status')!r}")
            if not DATE_RE.match(meta.get("date", "")):
                errors.append(f"I5 {_rel(adr)}: invalid date {meta.get('date')!r}")
    return errors


def _resolve_openspec_bin() -> str | None:
    env_bin = os.environ.get("OPENSPEC_BIN", "").strip()
    if env_bin and Path(env_bin).is_file():
        return env_bin
    found = shutil.which("openspec")
    if found:
        return found
    cached = Path.home() / ".cache" / "dsh-openspec" / "node_modules" / ".bin" / "openspec"
    return str(cached) if cached.is_file() else None


def check_i6_openspec_hygiene() -> list[str]:
    errors: list[str] = []
    cfg_path = OPENSPEC_DIR / "config.yaml"
    specs_dir = OPENSPEC_DIR / "specs"
    if not cfg_path.is_file():
        return ["I6 openspec/config.yaml missing"]

    cfg_text = cfg_path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore[import-untyped]
    except ImportError:
        if not re.search(r"^schema\s*:\s*\S+", cfg_text, re.MULTILINE):
            errors.append("I6 openspec/config.yaml: missing top-level `schema:`")
    else:
        try:
            parsed_cfg = yaml.safe_load(cfg_text)
        except yaml.YAMLError as exc:
            errors.append(f"I6 openspec/config.yaml: YAML parse failed: {exc}")
        else:
            if not isinstance(parsed_cfg, dict) or not str(parsed_cfg.get("schema") or "").strip():
                errors.append("I6 openspec/config.yaml: missing top-level `schema`")
            rules = parsed_cfg.get("rules") if isinstance(parsed_cfg, dict) else None
            if isinstance(rules, dict):
                for artifact, items in rules.items():
                    if not isinstance(items, list) or any(not isinstance(it, str) for it in items):
                        errors.append(f"I6 openspec/config.yaml: `rules.{artifact}` must be a list of strings")

    for skill in (
        "openspec",
        "openspec-propose",
        "openspec-apply-change",
        "openspec-archive-change",
        "openspec-explore",
        "openspec-sync-specs",
        "openspec-update-change",
        "openspec-verify-change",
    ):
        if not (REPO_ROOT / ".agents" / "skills" / skill / "SKILL.md").is_file():
            errors.append(f"I6 .agents/skills/{skill}/SKILL.md missing")

    spec_files = sorted(specs_dir.glob("*/spec.md")) if specs_dir.is_dir() else []
    if not spec_files:
        errors.append("I6 openspec/specs/: no `<domain>/spec.md` found")
        return errors

    spec_index_path = INTRANET_DOCS_DIR / "spec.md"
    spec_index_text = spec_index_path.read_text(encoding="utf-8") if spec_index_path.is_file() else ""

    for sp in spec_files:
        rel = _rel(sp)
        txt = sp.read_text(encoding="utf-8")
        if not re.search(r"^##\s+Purpose\b", txt, re.MULTILINE):
            errors.append(f"I6 {rel}: missing `## Purpose`")
        if not re.search(r"^##\s+Requirements\b", txt, re.MULTILINE):
            errors.append(f"I6 {rel}: missing `## Requirements`")
        if not re.search(r"^###\s+Requirement:\s+\S+", txt, re.MULTILINE):
            errors.append(f"I6 {rel}: requires at least one `### Requirement:`")
        if not re.search(r"\b(?:SHALL|MUST)\b", txt):
            errors.append(f"I6 {rel}: missing `SHALL` or `MUST`")
        if not re.search(r"^####\s+Scenario:\s+\S+", txt, re.MULTILINE):
            errors.append(f"I6 {rel}: requires at least one `#### Scenario:`")
        if spec_index_text and rel not in spec_index_text:
            errors.append(f"I6 docs/intranet/spec.md: missing index entry for `{rel}`")

    openspec_bin = _resolve_openspec_bin()
    if openspec_bin:
        for flag in ("--all", "--archived"):
            if flag == "--archived":
                archive_dir = OPENSPEC_DIR / "changes" / "archive"
                if not (archive_dir.is_dir() and any(p.is_dir() for p in archive_dir.iterdir())):
                    continue
            proc = subprocess.run(
                [openspec_bin, "validate", flag, "--strict", "--no-interactive"],
                cwd=str(REPO_ROOT),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=60,
                check=False,
            )
            if proc.returncode != 0:
                detail = (proc.stdout + "\n" + proc.stderr).strip()
                tail = " | ".join(ln.strip() for ln in detail.splitlines()[-6:] if ln.strip())
                errors.append(f"I6 openspec validate {flag} --strict failed: {tail or f'exit {proc.returncode}'}")
    return errors


def check_i7_runtime_and_cordis_smoke() -> list[str]:
    """Fast local runtime smoke: Cordis inject completeness, bundle patch YAML, .mjs syntax, and built ESM export check."""
    errors: list[str] = []
    pkg_dir = REPO_ROOT / "packages" / "intranet" / "xiaoxin-desktop"
    pkg_json_path = pkg_dir / "package.json"
    if not pkg_json_path.is_file():
        return ["I7 packages/intranet/xiaoxin-desktop/package.json missing"]

    pkg_data = json.loads(pkg_json_path.read_text(encoding="utf-8"))
    index_ts = pkg_dir / "src" / "index.ts"
    if not index_ts.is_file():
        errors.append("I7 packages/intranet/xiaoxin-desktop/src/index.ts missing")
    else:
        index_text = index_ts.read_text(encoding="utf-8")
        if re.search(r"export\s+const\s+inject\s*=\s*\{[\s\S]*?\b(?:required|optional)\s*:", index_text):
            errors.append(
                "I7 packages/intranet/xiaoxin-desktop/src/index.ts: Cordis v4 treats object keys in `export const inject` as required service names; never use `{ required, optional }`"
            )
        declared: set[str] = set()
        req_block = re.search(r"export\s+const\s+inject(?:\s*:\s*[^=]+)?\s*=\s*\[([\s\S]*?)\]", index_text)
        opt_block = re.search(r"export\s+const\s+OPTIONAL_HOST_SERVICES\s*=\s*\[([\s\S]*?)\]", index_text)
        if not req_block:
            errors.append("I7 packages/intranet/xiaoxin-desktop/src/index.ts: missing Cordis v4 array `export const inject = [...]`")
        else:
            declared.update(re.findall(r"['\"]([A-Za-z0-9_-]+)['\"]", req_block.group(1)))
        if opt_block:
            declared.update(re.findall(r"['\"]([A-Za-z0-9_-]+)['\"]", opt_block.group(1)))
        if declared or req_block:
            src_dir = pkg_dir / "src"
            for ts_file in sorted(src_dir.rglob("*.ts")):
                if ts_file.is_relative_to(src_dir / "client"):
                    continue
                content = ts_file.read_text(encoding="utf-8")
                for line_no, line in enumerate(content.splitlines(), start=1):
                    for match in re.finditer(r"\b(?:this\.)?ctx\??\.get\(\s*['\"]([A-Za-z0-9_-]+)['\"]\s*\)", line):
                        svc = match.group(1)
                        if svc not in declared:
                            errors.append(
                                f"I7 {_rel(ts_file)}:{line_no}: ctx.get('{svc}') is not declared in inject / OPTIONAL_HOST_SERVICES"
                            )

    dsh_bundle = (pkg_data.get("dsh") or {}).get("bundle") or {}
    patch_files = dsh_bundle.get("patch") or []
    forbidden_hosts = ("deepseeksvc.com", "download.deepseek.com", "api.deepseek.com", "updates.deepseek")
    for rel_patch in patch_files:
        patch_path = pkg_dir / rel_patch
        if not patch_path.is_file():
            errors.append(f"I7 missing bundle patch declared in package.json: {_rel(patch_path)}")
            continue
        raw_yaml = patch_path.read_text(encoding="utf-8")
        lower_yaml = raw_yaml.lower()
        for host in forbidden_hosts:
            if host in lower_yaml:
                errors.append(f"I7 {_rel(patch_path)}: forbidden public endpoint '{host}' in intranet bundle patch")
        try:
            import yaml  # type: ignore[import-untyped]
        except ImportError:
            pass
        else:
            class _CordisPatchLoader(yaml.SafeLoader):
                pass

            _CordisPatchLoader.add_constructor(
                "tag:yaml.org,2002:js",
                lambda loader, node: loader.construct_scalar(node),
            )
            try:
                parsed_yaml = yaml.load(raw_yaml, Loader=_CordisPatchLoader)
            except yaml.YAMLError as exc:
                errors.append(f"I7 {_rel(patch_path)}: YAML parse failed: {exc}")
            else:
                if not isinstance(parsed_yaml, list) or not parsed_yaml:
                    errors.append(f"I7 {_rel(patch_path)}: bundle patch must parse to a non-empty YAML list")

    node_bin = shutil.which("node")
    if node_bin:
        mjs_scripts = (
            REPO_ROOT / "apps" / "desktop" / "scripts" / "prepare-intranet-plugins.mjs",
            REPO_ROOT / "apps" / "desktop" / "scripts" / "desktop-package-environment.mjs",
            REPO_ROOT / "apps" / "desktop" / "scripts" / "electron-builder-config.mjs",
        )
        for script_path in mjs_scripts:
            if not script_path.is_file():
                errors.append(f"I7 missing desktop packaging script: {_rel(script_path)}")
                continue
            proc = subprocess.run(
                [node_bin, "--check", str(script_path)],
                cwd=str(REPO_ROOT),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=30,
                check=False,
            )
            if proc.returncode != 0:
                detail = (proc.stderr or proc.stdout).strip().splitlines()
                errors.append(f"I7 node --check {_rel(script_path)} failed: {detail[0] if detail else proc.returncode}")

        built_entry = pkg_dir / "lib" / "index.js"
        if built_entry.is_file():
            smoke_js = (
                f"import({json.dumps(built_entry.as_uri())}).then(m => {{"
                " if (m.name !== 'xiaoxin-desktop' || typeof m.apply !== 'function' || !Array.isArray(m.inject) || !m.Config) {"
                "   console.error('invalid xiaoxin-desktop ESM exports (inject must be Cordis v4 array)'); process.exit(2);"
                " }"
                "}).catch(e => { console.error(e); process.exit(1); });"
            )
            proc = subprocess.run(
                [node_bin, "--input-type=module", "-e", smoke_js],
                cwd=str(REPO_ROOT),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=30,
                check=False,
            )
            if proc.returncode != 0:
                detail = (proc.stderr or proc.stdout).strip().splitlines()
                errors.append(f"I7 built ESM smoke {_rel(built_entry)} failed: {detail[-1] if detail else proc.returncode}")
    return errors


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="dsh-intranet compliance & doc-gate check")
    parser.add_argument("--strict", action="store_true", help="reserved strict mode (all checks are blocking)")
    parser.parse_args(argv)

    checks = [
        ("I1 secrets & paths", check_i1_secrets_and_paths),
        ("I2 relative links", check_i2_relative_links),
        ("I3 upstream doc compat", check_i3_upstream_doc_compat),
        ("I4 budgets & pairing manifest", check_i4_manifests_and_budget),
        ("I5 intranet doc skeleton & ADRs", check_i5_skeleton_and_adrs),
        ("I6 OpenSpec hygiene & CLI validate", check_i6_openspec_hygiene),
        ("I7 runtime & Cordis inject smoke", check_i7_runtime_and_cordis_smoke),
    ]
    total_errors: list[str] = []
    for label, fn in checks:
        errs = fn()
        status = "PASS" if not errs else "FAIL"
        print(f"[{status}] {label}" + ("" if not errs else f" ({len(errs)} issue(s))"))
        for err in errs:
            print(f"  - {err}")
        total_errors.extend(errs)

    if total_errors:
        print(f"\nintranet-check: FAILED ({len(total_errors)} issue(s))")
        return 1
    print(f"\nintranet-check: PASS (all {len(checks)} checks green)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
