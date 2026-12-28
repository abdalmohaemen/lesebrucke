#!/usr/bin/env python3
"""
LeseBrücke V14.5.1 — Automated Static QA Gate
Runs automatically in GitHub Actions before building audio/catalog or deploying!
Verifies:
  1. Zero duplicate DOM IDs in index.html & zero missing static DOM IDs referenced in JS
  2. Zero broken cross-module window.LB*.* calls
  3. 100% script & asset parity across index.html, sw.js, and html-exporter.js
  4. 100% state-key parity between storage.js (defaultState/extractMetaPayload) and cloud-sync.js (mergeStates)
  5. Balanced JS delimiters, balanced CSS braces, and Standalone Quine-safety (zero literal <script> in JS)
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read_text(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def strip_js_comments(code: str) -> str:
    return re.sub(r"/\*[\s\S]*?\*/|//.*", "", code)


def check_js_balance(filepath: Path) -> None:
    src = filepath.read_text(encoding="utf-8")
    stack = []
    i = 0
    n = len(src)
    pairs = {")": "(", "]": "[", "}": "{"}
    in_str = None
    tpl_depth = []
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if in_str == "`" and ch == "$" and nxt == "{":
                stack.append("{")
                tpl_depth.append(len(stack))
                in_str = None
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch == "/" and nxt == "/":
            nl = src.find("\n", i)
            if nl == -1:
                break
            i = nl + 1
            continue
        if ch == "/" and nxt == "*":
            end = src.find("*/", i + 2)
            if end == -1:
                raise AssertionError(f"Unclosed block comment in {filepath.name}")
            i = end + 2
            continue
        if ch == "/":
            prev = src[:i].rstrip()
            if prev and (prev[-1] in "(=:[!?,&|;{" or prev.endswith("return")):
                i += 1
                in_cc = False
                while i < n:
                    rc = src[i]
                    if rc == "\\":
                        i += 2
                        continue
                    if rc == "[":
                        in_cc = True
                    elif rc == "]":
                        in_cc = False
                    elif rc == "/" and not in_cc:
                        i += 1
                        break
                    i += 1
                continue
        if ch in ('"', "'", "`"):
            in_str = ch
            i += 1
            continue
        if ch in "([{":
            stack.append(ch)
        elif ch in ")]}":
            if not stack or stack[-1] != pairs[ch]:
                raise AssertionError(f"Mismatched '{ch}' at char {i} in {filepath.name}")
            stack.pop()
            if ch == "}" and tpl_depth and len(stack) == tpl_depth[-1] - 1:
                tpl_depth.pop()
                in_str = "`"
        i += 1
    if stack or in_str is not None:
        raise AssertionError(f"Unclosed delimiter {stack}/{in_str} in {filepath.name}")


def main() -> int:
    errors = []
    idx = read_text("index.html")
    sw = read_text("sw.js")
    sw_clean = strip_js_comments(sw)
    he = read_text("assets/js/html-exporter.js")

    # 1. Duplicate DOM IDs & broken HTML asset links
    all_html_ids = re.findall(r'\bid="([^"]+)"', idx)
    dupes = sorted({x for x in all_html_ids if all_html_ids.count(x) > 1})
    if dupes:
        errors.append(f"Duplicate DOM IDs in index.html: {dupes}")

    for ref in re.findall(r'(?:src|href)="(assets/[^"]+|content/[^"]+|manifest\.webmanifest)"', idx):
        if not (ROOT / ref).exists():
            errors.append(f"Missing HTML asset on disk: {ref}")

    # 2. Gather ALL known DOM IDs (static HTML + dynamically rendered in JS)
    known_ids = set(all_html_ids) | {"lbCleanBodyTpl"}
    js_files = sorted((ROOT / "assets" / "js").glob("*.js"))
    for jf in js_files:
        txt = jf.read_text(encoding="utf-8")
        known_ids.update(re.findall(r'\bid="([A-Za-z0-9_-]+)"', txt))
        known_ids.update(re.findall(r"\bid='([A-Za-z0-9_-]+)'", txt))

    for jf in js_files:
        txt = strip_js_comments(jf.read_text(encoding="utf-8"))
        for m in re.finditer(r'getElementById\("([^"]+)"\)', txt):
            tid = m.group(1)
            if tid not in known_ids:
                ln = txt[: m.start()].count("\n") + 1
                errors.append(f"Missing DOM ID '{tid}' referenced in {jf.name}:{ln}")
        for m in re.finditer(r'querySelector\("#([A-Za-z0-9_-]+)"\)', txt):
            tid = m.group(1)
            if tid not in known_ids:
                ln = txt[: m.start()].count("\n") + 1
                errors.append(f"Missing DOM ID '#{tid}' queried in {jf.name}:{ln}")

    # 3. Cross-module window.LB*.* export vs call verification
    exports = {}
    for jf in js_files:
        txt = jf.read_text(encoding="utf-8")
        m_ns = re.search(r"window\.(LB\w+)\s*=\s*\(function", txt)
        if not m_ns:
            continue
        ns = m_ns.group(1)
        idx_ret = txt.rfind("return {")
        keys = set()
        if idx_ret >= 0:
            end_ret = txt.find("};", idx_ret)
            body = re.sub(r"//.*", "", txt[idx_ret + 8 : end_ret])
            for tok in body.split(","):
                tok = tok.strip()
                if not tok:
                    continue
                k = tok.split(":")[0].strip()
                if re.match(r"^[A-Za-z_$][\w$]*$", k):
                    keys.add(k)
        exports[ns] = keys

    for jf in js_files:
        txt = jf.read_text(encoding="utf-8")
        for ns, prop in re.findall(r"window\.(LB\w+)\.([A-Za-z_$][\w$]*)\s*=", txt):
            exports.setdefault(ns, set()).add(prop)

    for jf in js_files:
        txt = strip_js_comments(jf.read_text(encoding="utf-8"))
        for m in re.finditer(r"window\.(LB\w+)\.([A-Za-z_$][\w$]*)", txt):
            ns, prop = m.group(1), m.group(2)
            if ns in exports and prop not in exports[ns]:
                ln = txt[: m.start()].count("\n") + 1
                errors.append(f"Broken module call {ns}.{prop} in {jf.name}:{ln}")

    # 4. Script & SW asset parity
    idx_scripts = re.findall(r'<script\s+src="([^"]+)"></script>', idx)
    sw_scripts = [p[2:] for p in re.findall(r'"(\./(?:assets/js|content)/[^"]+\.js)"', sw_clean)]
    he_scripts = [p[2:] for p in re.findall(r'"(\./(?:assets/js|content)/[^"]+\.js)"', he)]

    if not idx_scripts or idx_scripts[0] != "assets/js/core-utils.js":
        errors.append("assets/js/core-utils.js must be the FIRST script in index.html")

    missing_sw = set(idx_scripts) - set(sw_scripts)
    if missing_sw:
        errors.append(f"Scripts in index.html missing from sw.js CRITICAL_ASSETS: {sorted(missing_sw)}")

    missing_he = set(idx_scripts) - set(he_scripts) - {"content/stories/story-01.js", "content/stories/story-02.js"}
    if missing_he:
        errors.append(f"Scripts in index.html missing from html-exporter.js: {sorted(missing_he)}")

    for u in re.findall(r'"(\./[^"]*)"', sw_clean):
        if u != "./" and not (ROOT / u[2:]).exists():
            errors.append(f"sw.js asset missing on disk: {u}")

    # 5. State key parity between storage.js & cloud-sync.js
    st = read_text("assets/js/storage.js")
    cs = read_text("assets/js/cloud-sync.js")
    m_def = re.search(r"const defaultState = \(\) => \(\{([\s\S]*?)\n  \}\);", st)
    m_ext = re.search(r"function extractMetaPayload\(st\) \{\s*return \{([\s\S]*?)\n    \};", st)
    m_mrg = re.search(r"return \{\s*\n      settings: mergedSettings,([\s\S]*?)\n    \};", cs)
    if m_def and m_ext and m_mrg:
        def_k = set(re.findall(r"^    ([A-Za-z_]\w*)\s*:", m_def.group(1), re.M))
        ext_k = set(re.findall(r"^      ([A-Za-z_]\w*)\s*:", m_ext.group(1), re.M))
        mrg_k = {"settings"} | set(re.findall(r"^      ([A-Za-z_]\w*)\s*:", m_mrg.group(1), re.M))
        if (def_k - ext_k) != {"customCovers", "customStories"}:
            errors.append(f"extractMetaPayload mismatch: {def_k - ext_k}")
        if def_k != mrg_k:
            errors.append(f"storage.js vs cloud-sync.js mergeStates mismatch: {(def_k - mrg_k) | (mrg_k - def_k)}")
    else:
        errors.append("Failed to locate defaultState / extractMetaPayload / mergeStates anchors")

    # 6. CSS brace balance & JS delimiter balance + Quine-safety
    for cf in sorted((ROOT / "assets" / "css").glob("*.css")):
        txt = cf.read_text(encoding="utf-8")
        if txt.count("{") != txt.count("}"):
            errors.append(f"Unbalanced CSS braces in {cf.name}")

    all_js = list(js_files) + sorted((ROOT / "content").rglob("*.js"))
    for jf in all_js:
        try:
            check_js_balance(jf)
        except AssertionError as exc:
            errors.append(str(exc))
        txt = jf.read_text(encoding="utf-8")
        if "<script" in txt.lower() or "</script" in txt.lower():
            errors.append(f"Literal <script> tag violates Standalone Quine-safety in {jf.name}")

    # 7. Permanent Guard: Ensure active listening word/sentence highlight classes match reader.css!
    au_txt = read_text("assets/js/audio-reader.js")
    rcss_txt = read_text("assets/css/reader.css")
    for cls in ("reading-word", "reading-sent"):
        if cls not in au_txt or f".{cls}" not in rcss_txt:
            errors.append(f"Audio highlight class '.{cls}' mismatch between audio-reader.js and reader.css!")

    if errors:
        print(f"[QA FAILED] {len(errors)} issue(s) detected:")
        for e in errors:
            print("  - " + e)
        return 1

    print(f"[QA PASSED] 100% clean across {len(all_js)} JS modules, 4 CSS files, index.html ({len(all_html_ids)} IDs), sw.js & CRDT schema!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
