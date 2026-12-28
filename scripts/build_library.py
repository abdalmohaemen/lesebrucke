#!/usr/bin/env python3
"""
LeseBrücke V14.5.1 — Multi-Voice HD Neural German Studio, Millisecond Karaoke & Cloud Catalog Builder
Supports Microsoft's ultra-natural Multilingual HD German voices (Florian HD, Seraphina HD)
alongside Conrad & Katja, with automatic WordBoundary + SentenceBoundary karaoke alignment!
"""
import argparse
import asyncio
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORIES_DIR = ROOT / "content" / "stories"
LIBRARY_DIR = ROOT / "content" / "library"
CATALOG_DIR = ROOT / "content" / "catalog"
AUDIO_DIR = ROOT / "content" / "audio"
CATALOG_JSON = ROOT / "content" / "catalog.json"
VERSION_JSON = ROOT / "version.json"
SW_JS = ROOT / "sw.js"
PWA_JS = ROOT / "assets" / "js" / "pwa-manager.js"
INDEX_HTML = ROOT / "index.html"

WORD_RE = re.compile(r"[A-Za-zÄÖÜäöüßéèêàáâîïôûÉÈÊÀÁÂÎÏÔÛ]+(?:-[A-Za-zÄÖÜäöüßéèêàáâîïôûÉÈÊÀÁÂÎÏÔÛ]+)*")
SENT_SPLIT_RE = re.compile(r'[^.!?]+[.!?]+["”»„“]?|[^.!?]+$')

# Curated ultra-natural German Neural Voices (HD Multilingual first!)
VOICE_CATALOG = {
    "florian": {
        "key": "florian",
        "voiceId": "de-DE-FlorianMultilingualNeural",
        "labelAr": "فلوريان HD (رجالي طبيعي جداً)",
        "shortAr": "فلوريان HD",
        "gender": "male",
        "isHd": True,
    },
    "seraphina": {
        "key": "seraphina",
        "voiceId": "de-DE-SeraphinaMultilingualNeural",
        "labelAr": "سيرافينا HD (نسائي طبيعي جداً)",
        "shortAr": "سيرافينا HD",
        "gender": "female",
        "isHd": True,
    },
    "conrad": {
        "key": "conrad",
        "voiceId": "de-DE-ConradNeural",
        "labelAr": "كونراد (رجالي هادئ وعميق)",
        "shortAr": "كونراد",
        "gender": "male",
        "isHd": False,
    },
    "katja": {
        "key": "katja",
        "voiceId": "de-DE-KatjaNeural",
        "labelAr": "كاتيا (نسائي واضح للمتعلمين)",
        "shortAr": "كاتيا",
        "gender": "female",
        "isHd": False,
    },
}

ALL_VOICE_KEYS = ["florian", "seraphina", "conrad", "katja"]


def resolve_voice_keys(spec: str) -> list[str]:
    raw = (spec or "florian,seraphina").strip().lower()
    if raw == "all":
        return list(ALL_VOICE_KEYS)
    keys = []
    for part in raw.split(","):
        p = part.strip()
        if not p:
            continue
        if p in VOICE_CATALOG:
            if p not in keys:
                keys.append(p)
        else:
            # Also accept full voiceId like de-DE-FlorianMultilingualNeural
            for k, meta in VOICE_CATALOG.items():
                if meta["voiceId"].lower() == p and k not in keys:
                    keys.append(k)
    return keys or ["florian", "seraphina"]


def js_object_literal_to_json(src: str) -> str:
    out = []
    i = 0
    n = len(src)
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if ch == '"':
            j = i + 1
            while j < n:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == '"':
                    j += 1
                    break
                j += 1
            out.append(src[i:j])
            i = j
            continue
        if ch == "'":
            j = i + 1
            buf = ['"']
            while j < n:
                c = src[j]
                if c == "\\":
                    if j + 1 < n and src[j + 1] == "'":
                        buf.append("'")
                    else:
                        buf.append(src[j : j + 2])
                    j += 2
                    continue
                if c == '"':
                    buf.append('\\"')
                    j += 1
                    continue
                if c == "'":
                    j += 1
                    break
                buf.append(c)
                j += 1
            buf.append('"')
            out.append("".join(buf))
            i = j
            continue
        if ch == "/" and nxt == "/":
            nl = src.find("\n", i + 2)
            i = n if nl == -1 else nl + 1
            continue
        if ch == "/" and nxt == "*":
            end = src.find("*/", i + 2)
            i = n if end == -1 else end + 2
            continue
        if ch.isalpha() or ch in ("_", "$"):
            j = i + 1
            while j < n and (src[j].isalnum() or src[j] in ("_", "$")):
                j += 1
            ident = src[i:j]
            k = j
            while k < n and src[k] in " \t\r\n":
                k += 1
            if k < n and src[k] == ":":
                out.append(f'"{ident}"')
                i = j
                continue
            out.append(ident)
            i = j
            continue
        out.append(ch)
        i += 1
    result = "".join(out)
    result = re.sub(r",(\s*[}\]])", r"\1", result)
    return result


def parse_js_story_file(path: Path) -> list[dict]:
    raw = path.read_text(encoding="utf-8")
    idx = raw.find("register(")
    if idx < 0:
        return []
    brace_start = raw.find("{", idx)
    brace_end = raw.rfind("}")
    if brace_start < 0 or brace_end <= brace_start:
        return []
    body = raw[brace_start : brace_end + 1]
    try:
        obj = json.loads(body)
        return [obj] if isinstance(obj, dict) else []
    except json.JSONDecodeError:
        obj = json.loads(js_object_literal_to_json(body))
        return [obj] if isinstance(obj, dict) else []


def load_library_json_file(path: Path) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    if isinstance(data, dict):
        if isinstance(data.get("customStories"), list):
            return [x for x in data["customStories"] if isinstance(x, dict)]
        return [data]
    return []


def validate_story(story: dict, source_name: str) -> None:
    sid = story.get("id")
    if not sid or not isinstance(sid, str):
        raise ValueError(f"[{source_name}] Story missing valid string 'id'")
    if not story.get("titleDe"):
        raise ValueError(f"[{source_name}:{sid}] Missing 'titleDe'")
    paras = story.get("paragraphs")
    if not isinstance(paras, list) or not paras:
        raise ValueError(f"[{source_name}:{sid}] Missing non-empty 'paragraphs'")
    vocab_ids = {v.get("id") for v in (story.get("vocab") or []) if isinstance(v, dict)}
    for p_idx, raw_p in enumerate(paras):
        for tid, _surf in re.findall(r"\[\[([^|\]]+)\|([^\]]+)\]\]", raw_p):
            if tid not in vocab_ids:
                raise ValueError(f"[{source_name}:{sid}] Paragraph {p_idx+1} references unknown vocab id '{tid}'")


def normalize_word(w: str) -> str:
    return re.sub(r"[^a-zäöüßéèêàáâîïôû]", "", (w or "").lower())


def parse_paragraph_segments(raw_p: str) -> tuple[str, list[dict]]:
    segments = []
    clean_parts = []
    clean_len = 0
    last = 0
    for m in re.finditer(r"\[\[([^|\]]+)\|([^\]]+)\]\]", raw_p or ""):
        if m.start() > last:
            plain = raw_p[last : m.start()]
            segments.append({"type": "plain", "text": plain, "start": clean_len, "end": clean_len + len(plain)})
            clean_parts.append(plain)
            clean_len += len(plain)
        surf = m.group(2)
        segments.append({"type": "primary", "id": m.group(1), "text": surf, "start": clean_len, "end": clean_len + len(surf)})
        clean_parts.append(surf)
        clean_len += len(surf)
        last = m.end()
    if last < len(raw_p or ""):
        tail = raw_p[last:]
        segments.append({"type": "plain", "text": tail, "start": clean_len, "end": clean_len + len(tail)})
        clean_parts.append(tail)
        clean_len += len(tail)
    return "".join(clean_parts), segments


def extract_story_sentences_with_dom_tokens(story: dict) -> list[dict]:
    out = []
    paras = story.get("paragraphs") or []
    sents_meta = story.get("sentences")
    for p_idx, raw_p in enumerate(paras):
        clean_p, segments = parse_paragraph_segments(raw_p)
        if not clean_p.strip():
            continue

        sent_texts = []
        if isinstance(sents_meta, list) and p_idx < len(sents_meta) and isinstance(sents_meta[p_idx], list) and sents_meta[p_idx]:
            for s_obj in sents_meta[p_idx]:
                de = (s_obj.get("de") or "").strip() if isinstance(s_obj, dict) else ""
                if de:
                    sent_texts.append(de)
        else:
            for seg in SENT_SPLIT_RE.findall(clean_p):
                s = re.sub(r"\s+", " ", seg).strip()
                if s:
                    sent_texts.append(s)

        cursor = 0
        for s_text in sent_texts:
            pos = clean_p.find(s_text, cursor)
            if pos < 0:
                pos = cursor
            slice_start = pos
            slice_end = pos + len(s_text)
            cursor = slice_end

            dom_tokens = []
            for seg in segments:
                if seg["end"] <= slice_start or seg["start"] >= slice_end:
                    continue
                if seg["type"] == "primary":
                    surf = seg["text"].strip()
                    if surf:
                        dom_tokens.append(surf)
                else:
                    sub_from = max(0, slice_start - seg["start"])
                    sub_to = min(len(seg["text"]), slice_end - seg["start"])
                    sub_txt = seg["text"][sub_from:sub_to]
                    for w in WORD_RE.findall(sub_txt):
                        dom_tokens.append(w)

            out.append({"de": s_text, "pIdx": p_idx, "dom_tokens": dom_tokens})
    return out


def interpolate_words_within_sentence(s_idx: int, dom_tokens: list[str], start_ms: int, end_ms: int) -> list[dict]:
    """Smooth syllable/length-weighted word timings when a Multilingual HD voice emits SentenceBoundary only."""
    if not dom_tokens:
        return []
    span = max(200, int(end_ms) - int(start_ms))
    weights = [max(2.0, len(t) * 1.0 + (1.5 if " " in t else 0.0)) for t in dom_tokens]
    total_w = sum(weights) or 1.0
    words = []
    acc = 0.0
    for w_idx, tok in enumerate(dom_tokens):
        w_start = int(round(start_ms + (acc / total_w) * span))
        acc += weights[w_idx]
        w_end = int(round(start_ms + (acc / total_w) * span))
        words.append({
            "t": tok,
            "sIdx": s_idx,
            "wIdx": w_idx,
            "startMs": w_start,
            "endMs": max(w_start + 50, w_end),
        })
    return words


def align_boundaries_to_sentences(
    sent_items: list[dict],
    raw_words: list[dict],
    raw_sents: list[dict],
    duration_ms: int,
) -> tuple[list[dict], list[dict]]:
    """Align edge-tts WordBoundary OR SentenceBoundary events onto exact (sIdx, wIdx) DOM spans."""
    # Path A: Exact WordBoundary events available (highest precision!)
    if raw_words:
        expected_subwords = []
        for s_idx, item in enumerate(sent_items):
            dom_toks = item["dom_tokens"]
            for w_idx, dom_tok in enumerate(dom_toks):
                sub_parts = WORD_RE.findall(dom_tok) or [dom_tok]
                for sp in sub_parts:
                    norm_sp = normalize_word(sp)
                    if norm_sp:
                        expected_subwords.append((s_idx, w_idx, dom_tok, norm_sp))

        aligned_words = []
        sent_bounds = {i: [None, None] for i in range(len(sent_items))}
        e_cursor = 0
        total_exp = len(expected_subwords)

        for rw in raw_words:
            rw_norm = normalize_word(rw.get("t", ""))
            if not rw_norm:
                continue
            if e_cursor >= total_exp:
                if aligned_words and rw_norm in normalize_word(aligned_words[-1]["t"]):
                    aligned_words[-1]["endMs"] = max(aligned_words[-1]["endMs"], rw["endMs"])
                    ps = aligned_words[-1]["sIdx"]
                    sent_bounds[ps][1] = max(sent_bounds[ps][1] or 0, rw["endMs"])
                continue

            matched_pos = -1
            lookahead = min(total_exp, e_cursor + 6)
            for k in range(e_cursor, lookahead):
                exp_norm = expected_subwords[k][3]
                if exp_norm == rw_norm or (len(rw_norm) >= 3 and (exp_norm.startswith(rw_norm) or rw_norm.startswith(exp_norm))):
                    matched_pos = k
                    break

            if matched_pos < 0:
                if aligned_words:
                    aligned_words[-1]["endMs"] = max(aligned_words[-1]["endMs"], rw["endMs"])
                    ps = aligned_words[-1]["sIdx"]
                    sent_bounds[ps][1] = max(sent_bounds[ps][1] or 0, rw["endMs"])
                continue

            s_idx, w_idx, orig_dom_tok, _ = expected_subwords[matched_pos]
            if aligned_words and aligned_words[-1]["sIdx"] == s_idx and aligned_words[-1]["wIdx"] == w_idx:
                aligned_words[-1]["endMs"] = max(aligned_words[-1]["endMs"], rw["endMs"])
            else:
                aligned_words.append({
                    "t": orig_dom_tok,
                    "sIdx": s_idx,
                    "wIdx": w_idx,
                    "startMs": rw["startMs"],
                    "endMs": rw["endMs"],
                })
            if sent_bounds[s_idx][0] is None:
                sent_bounds[s_idx][0] = rw["startMs"]
            sent_bounds[s_idx][1] = max(sent_bounds[s_idx][1] or rw["endMs"], rw["endMs"])
            e_cursor = matched_pos + 1

        sent_list = []
        prev_end = 0
        for s_idx in range(len(sent_items)):
            st, en = sent_bounds[s_idx]
            if st is None:
                st = prev_end
            if en is None or en <= st:
                en = min(duration_ms, st + 1500)
            sent_list.append({"idx": s_idx, "startMs": int(st), "endMs": int(en)})
            prev_end = int(en)

        return sent_list, aligned_words

    # Path B: Multilingual HD voices emitting exact SentenceBoundary events (no WordBoundary)
    if raw_sents:
        sent_list = []
        aligned_words = []
        r_cursor = 0
        r_total = len(raw_sents)
        prev_end = 0

        for s_idx, item in enumerate(sent_items):
            target_norm = normalize_word(item["de"])[:28]
            matched = None
            if r_cursor < r_total:
                # Try fuzzy match within lookahead window of 3 sentence events
                for k in range(r_cursor, min(r_total, r_cursor + 3)):
                    cand_norm = normalize_word(raw_sents[k].get("t", ""))[:28]
                    if cand_norm and target_norm and (cand_norm[:12] == target_norm[:12] or cand_norm in target_norm or target_norm in cand_norm):
                        matched = raw_sents[k]
                        r_cursor = k + 1
                        break
                if matched is None:
                    matched = raw_sents[r_cursor]
                    r_cursor += 1

            if matched:
                st = int(matched["startMs"])
                en = int(matched["endMs"])
            else:
                st = prev_end
                en = min(duration_ms, st + max(900, len(item["de"]) * 62))

            if en <= st:
                en = st + 800
            sent_list.append({"idx": s_idx, "startMs": st, "endMs": en})
            aligned_words.extend(interpolate_words_within_sentence(s_idx, item["dom_tokens"], st, en))
            prev_end = en

        return sent_list, aligned_words

    # Path C: Pure proportional safety fallback (never returns empty timings!)
    weights = [max(8.0, len(item["de"]) + 8.0) for item in sent_items]
    total_w = sum(weights) or 1.0
    sent_list = []
    aligned_words = []
    acc = 0.0
    for s_idx, item in enumerate(sent_items):
        st = int(round((acc / total_w) * duration_ms))
        acc += weights[s_idx]
        en = int(round((acc / total_w) * duration_ms))
        sent_list.append({"idx": s_idx, "startMs": st, "endMs": max(st + 400, en)})
        aligned_words.extend(interpolate_words_within_sentence(s_idx, item["dom_tokens"], st, max(st + 400, en)))
    return sent_list, aligned_words


def build_speech_script(sent_items: list[dict]) -> str:
    """Join sentences cleanly with natural paragraph breaks so HD narrators breathe smoothly."""
    parts = []
    last_p = None
    for item in sent_items:
        p_idx = item.get("pIdx", 0)
        if last_p is not None:
            parts.append("\n\n" if p_idx != last_p else "\n")
        parts.append(item["de"])
        last_p = p_idx
    return "".join(parts)


async def synthesize_neural_voice(story_id: str, voice_key: str, sent_items: list[dict], text_hash: str) -> dict:
    import edge_tts

    meta = VOICE_CATALOG[voice_key]
    voice_id = meta["voiceId"]
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    mp3_path = AUDIO_DIR / f"{story_id}__{voice_key}.mp3"
    timings_path = AUDIO_DIR / f"{story_id}__{voice_key}.timings.json"

    full_german = build_speech_script(sent_items)
    audio_chunks = bytearray()
    raw_words = []
    raw_sents = []
    max_end_ms = 0
    last_err = None

    for attempt in range(1, 4):
        try:
            audio_chunks = bytearray()
            raw_words = []
            raw_sents = []
            max_end_ms = 0

            # Request WordBoundary first; Multilingual HD voices emit SentenceBoundary if WordBoundary isn't enabled
            try:
                communicate = edge_tts.Communicate(full_german, voice=voice_id, rate="+0%", boundary="WordBoundary")
            except TypeError:
                communicate = edge_tts.Communicate(full_german, voice=voice_id, rate="+0%")

            async for chunk in communicate.stream():
                ctype = chunk.get("type")
                if ctype == "audio":
                    audio_chunks.extend(chunk["data"])
                elif ctype == "WordBoundary":
                    start_ms = int(round(chunk["offset"] / 10000))
                    dur_ms = int(round(chunk["duration"] / 10000))
                    end_ms = start_ms + max(60, dur_ms)
                    max_end_ms = max(max_end_ms, end_ms)
                    raw_words.append({"t": chunk.get("text", ""), "startMs": start_ms, "endMs": end_ms})
                elif ctype == "SentenceBoundary":
                    start_ms = int(round(chunk["offset"] / 10000))
                    dur_ms = int(round(chunk["duration"] / 10000))
                    end_ms = start_ms + max(200, dur_ms)
                    max_end_ms = max(max_end_ms, end_ms)
                    raw_sents.append({"t": chunk.get("text", ""), "startMs": start_ms, "endMs": end_ms})

            # If Multilingual voice returned audio with 0 boundaries under WordBoundary, re-try with SentenceBoundary once!
            if len(audio_chunks) >= 500 and not raw_words and not raw_sents:
                try:
                    sb_audio = bytearray()
                    sb_sents = []
                    sb_max = 0
                    comm2 = edge_tts.Communicate(full_german, voice=voice_id, rate="+0%", boundary="SentenceBoundary")
                    async for chunk in comm2.stream():
                        ctype = chunk.get("type")
                        if ctype == "audio":
                            sb_audio.extend(chunk["data"])
                        elif ctype == "SentenceBoundary":
                            start_ms = int(round(chunk["offset"] / 10000))
                            dur_ms = int(round(chunk["duration"] / 10000))
                            end_ms = start_ms + max(200, dur_ms)
                            sb_max = max(sb_max, end_ms)
                            sb_sents.append({"t": chunk.get("text", ""), "startMs": start_ms, "endMs": end_ms})
                    if len(sb_audio) >= 500 and sb_sents:
                        audio_chunks = sb_audio
                        raw_sents = sb_sents
                        max_end_ms = sb_max
                except Exception:
                    pass

            if len(audio_chunks) >= 500:
                last_err = None
                break
            last_err = RuntimeError(f"Empty MP3 on attempt {attempt}")
        except Exception as exc:
            last_err = exc
        await asyncio.sleep(2 * attempt)

    if last_err is not None or len(audio_chunks) < 500:
        raise RuntimeError(f"Failed to synthesize {story_id} ({voice_id}) after 3 attempts: {last_err}")

    mp3_path.write_bytes(bytes(audio_chunks))
    # Estimate fallback duration from standard 48kbps edge-tts MP3 bitrate (6000 B/s) if boundary max_end_ms == 0
    est_dur_ms = max(2000, int((len(audio_chunks) / 6000.0) * 1000))
    duration_ms = max(max_end_ms + 250, 1000) if max_end_ms > 0 else est_dur_ms
    sent_list, aligned_words = align_boundaries_to_sentences(sent_items, raw_words, raw_sents, duration_ms)
    mode_tag = "word" if raw_words else ("sentence+interp" if raw_sents else "proportional")

    timings_payload = {
        "version": 2,
        "storyId": story_id,
        "voiceKey": voice_key,
        "voice": voice_id,
        "labelAr": meta["labelAr"],
        "timingMode": mode_tag,
        "textHash": text_hash,
        "durationMs": duration_ms,
        "sentences": sent_list,
        "words": aligned_words,
    }
    timings_path.write_text(json.dumps(timings_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  [TTS] {story_id}__{voice_key}.mp3 ({len(audio_chunks):,} B | {mode_tag} | {len(sent_list)} sents | {voice_id})")
    return timings_payload


def compute_core_app_hash() -> str:
    h = hashlib.sha256()
    targets = [INDEX_HTML]
    for folder in [ROOT / "assets" / "css", ROOT / "assets" / "js"]:
        if folder.exists():
            targets.extend(sorted(folder.glob("*")))
    for p in targets:
        if not p.is_file():
            continue
        txt = p.read_text(encoding="utf-8", errors="ignore")
        if p.name == "pwa-manager.js":
            txt = re.sub(r'const APP_VERSION = "[^"]+";', 'const APP_VERSION = "";', txt)
        elif p.name == "index.html":
            txt = re.sub(r"V\d+\.\d+(?:\.\d+)?", "V_VER", txt)
        h.update(p.name.encode("utf-8"))
        h.update(txt.encode("utf-8"))
    return h.hexdigest()[:16]


def maybe_auto_bump_version() -> bool:
    if not VERSION_JSON.exists() or not SW_JS.exists():
        return False
    v_data = json.loads(VERSION_JSON.read_text(encoding="utf-8"))
    current_hash = compute_core_app_hash()
    prev_hash = v_data.get("assetsHash")
    if prev_hash == current_hash:
        return False

    if not prev_hash:
        v_data["assetsHash"] = current_hash
        VERSION_JSON.write_text(json.dumps(v_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return True

    parts = [int(x) for x in str(v_data.get("version", "13.4.0")).split(".")]
    while len(parts) < 3:
        parts.append(0)
    parts[2] += 1
    new_ver = f"{parts[0]}.{parts[1]}.{parts[2]}"
    new_short = f"V{parts[0]}.{parts[1]}.{parts[2]}"

    v_data["version"] = new_ver
    v_data["shortVersion"] = new_short
    v_data["buildDate"] = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    v_data["assetsHash"] = current_hash
    VERSION_JSON.write_text(json.dumps(v_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    sw_txt = SW_JS.read_text(encoding="utf-8")
    sw_txt = re.sub(r'const CACHE_VERSION = "lesebruecke-pwa-v[^"]+";', f'const CACHE_VERSION = "lesebruecke-pwa-v{new_ver}";', sw_txt, count=1)
    SW_JS.write_text(sw_txt, encoding="utf-8")

    if PWA_JS.exists():
        pwa_txt = PWA_JS.read_text(encoding="utf-8")
        pwa_txt = re.sub(r'const APP_VERSION = "[^"]+";', f'const APP_VERSION = "{new_ver}";', pwa_txt, count=1)
        PWA_JS.write_text(pwa_txt, encoding="utf-8")

    print(f"  [AUTO-BUMP] Updated PWA version -> {new_ver}")
    return True


async def main():
    parser = argparse.ArgumentParser(description="Build LeseBrücke Multi-Voice HD Neural Audio & Cloud Catalog")
    parser.add_argument("--voices", default="florian,seraphina", help="Comma-separated voice keys or 'all' (florian,seraphina,conrad,katja)")
    parser.add_argument("--voice", default="", help="Backward-compatible single voice flag")
    parser.add_argument("--force-audio", action="store_true", help="Regenerate MP3 + timings even if unchanged")
    parser.add_argument("--skip-audio", action="store_true", help="Build catalog.json without calling edge-tts")
    parser.add_argument("--auto-bump", action="store_true", help="Auto-bump sw.js & version.json if core app assets changed")
    args = parser.parse_args()

    target_voice_keys = resolve_voice_keys(args.voice if args.voice else args.voices)
    CATALOG_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    stories_by_id: dict[str, tuple[dict, bool]] = {}
    if STORIES_DIR.exists():
        for p in sorted(STORIES_DIR.glob("*.js")):
            for st in parse_js_story_file(p):
                validate_story(st, p.name)
                stories_by_id[st["id"]] = (st, True)

    if LIBRARY_DIR.exists():
        for p in sorted(LIBRARY_DIR.glob("*.json")):
            for st in load_library_json_file(p):
                validate_story(st, p.name)
                is_bi = st["id"] in stories_by_id and stories_by_id[st["id"]][1]
                stories_by_id[st["id"]] = (st, is_bi)

    catalog_entries = []
    sorted_items = sorted(stories_by_id.values(), key=lambda x: (int(x[0].get("order") or 999), x[0]["id"]))

    for story, is_built_in in sorted_items:
        sid = story["id"]
        sent_items = extract_story_sentences_with_dom_tokens(story)
        clean_prose = " ".join(item["de"] for item in sent_items)
        word_count = len(WORD_RE.findall(clean_prose))

        story_url = None
        if not is_built_in:
            cat_file = CATALOG_DIR / f"{sid}.json"
            cat_file.write_text(json.dumps(story, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            story_url = f"./content/catalog/{sid}.json"

        # 1. Synthesize requested voices if missing or text changed
        if not args.skip_audio:
            for vk in target_voice_keys:
                v_meta = VOICE_CATALOG[vk]
                v_hash = hashlib.sha256(f"{v_meta['voiceId']}::{clean_prose}".encode("utf-8")).hexdigest()[:16]
                mp3_p = AUDIO_DIR / f"{sid}__{vk}.mp3"
                tim_p = AUDIO_DIR / f"{sid}__{vk}.timings.json"
                needs = args.force_audio or not mp3_p.exists() or not tim_p.exists()
                if not needs:
                    try:
                        ex = json.loads(tim_p.read_text(encoding="utf-8"))
                        if ex.get("textHash") != v_hash:
                            needs = True
                    except Exception:
                        needs = True
                if needs:
                    await synthesize_neural_voice(sid, vk, sent_items, v_hash)

        # 2. Discover ALL generated voices currently on disk for this story (HD first!)
        voices_list = []
        for vk in ALL_VOICE_KEYS:
            v_meta = VOICE_CATALOG[vk]
            mp3_p = AUDIO_DIR / f"{sid}__{vk}.mp3"
            tim_p = AUDIO_DIR / f"{sid}__{vk}.timings.json"
            if mp3_p.exists() and mp3_p.stat().st_size > 500:
                dur_ms = 0
                has_t = tim_p.exists() and tim_p.stat().st_size > 20
                if has_t:
                    try:
                        dur_ms = int(json.loads(tim_p.read_text(encoding="utf-8")).get("durationMs") or 0)
                    except Exception:
                        pass
                voices_list.append({
                    "key": vk,
                    "voiceId": v_meta["voiceId"],
                    "labelAr": v_meta["labelAr"],
                    "shortAr": v_meta["shortAr"],
                    "gender": v_meta["gender"],
                    "isHd": v_meta["isHd"],
                    "audioUrl": f"./content/audio/{sid}__{vk}.mp3",
                    "timingsUrl": f"./content/audio/{sid}__{vk}.timings.json" if has_t else None,
                    "bytes": mp3_p.stat().st_size,
                    "durationMs": dur_ms,
                })

        # Also preserve legacy single-file <sid>.mp3 if no multi-voice files exist yet
        if not voices_list:
            leg_mp3 = AUDIO_DIR / f"{sid}.mp3"
            leg_tim = AUDIO_DIR / f"{sid}.timings.json"
            if leg_mp3.exists() and leg_mp3.stat().st_size > 500:
                has_t = leg_tim.exists() and leg_tim.stat().st_size > 20
                dur_ms = 0
                v_id = "de-DE-KatjaNeural"
                if has_t:
                    try:
                        to = json.loads(leg_tim.read_text(encoding="utf-8"))
                        dur_ms = int(to.get("durationMs") or 0)
                        v_id = to.get("voice") or v_id
                    except Exception:
                        pass
                voices_list.append({
                    "key": "katja",
                    "voiceId": v_id,
                    "labelAr": "كاتيا (صوت سابق)",
                    "shortAr": "كاتيا",
                    "gender": "female",
                    "isHd": False,
                    "audioUrl": f"./content/audio/{sid}.mp3",
                    "timingsUrl": f"./content/audio/{sid}.timings.json" if has_t else None,
                    "bytes": leg_mp3.stat().st_size,
                    "durationMs": dur_ms,
                })

        primary_v = voices_list[0] if voices_list else None
        catalog_entries.append({
            "id": sid,
            "order": int(story.get("order") or 999),
            "titleDe": story.get("titleDe", sid),
            "titleAr": story.get("titleAr", ""),
            "summaryAr": story.get("summaryAr", ""),
            "level": story.get("level", "A2"),
            "category": story.get("category", "daily"),
            "wordCount": word_count,
            "readingTimeMin": int(story.get("readingTimeMin") or max(1, round(word_count / 95))),
            "isBuiltIn": is_built_in,
            "storyUrl": story_url,
            "hasAudio": bool(primary_v),
            "audioUrl": primary_v["audioUrl"] if primary_v else None,
            "timingsUrl": primary_v["timingsUrl"] if primary_v else None,
            "audioBytes": primary_v["bytes"] if primary_v else 0,
            "durationMs": primary_v["durationMs"] if primary_v else 0,
            "voice": primary_v["voiceId"] if primary_v else VOICE_CATALOG[target_voice_keys[0]]["voiceId"],
            "voices": voices_list,
        })

    # P1 Fix: Clean up orphaned catalog JSONs & audio files whose source story was removed!
    active_ids = set(stories_by_id.keys())
    for old_cat in CATALOG_DIR.glob("*.json"):
        if old_cat.stem not in active_ids:
            try:
                old_cat.unlink()
                print(f"  [CLEANUP] Removed orphaned catalog file: {old_cat.name}")
            except Exception:
                pass
    for old_aud in AUDIO_DIR.glob("*"):
        if old_aud.name == ".gitkeep" or not old_aud.is_file():
            continue
        base_sid = old_aud.name.split("__")[0].split(".")[0]
        if base_sid and base_sid not in active_ids:
            try:
                old_aud.unlink()
                print(f"  [CLEANUP] Removed orphaned audio file: {old_aud.name}")
            except Exception:
                pass

    catalog_payload = {
        "schema": "lesebruecke-catalog-v2",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "availableVoices": [VOICE_CATALOG[k] for k in ALL_VOICE_KEYS],
        "count": len(catalog_entries),
        "stories": catalog_entries,
    }
    CATALOG_JSON.write_text(json.dumps(catalog_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[CATALOG] Built content/catalog.json ({len(catalog_entries)} stories, voices={','.join(target_voice_keys)}).")

    if args.auto_bump:
        maybe_auto_bump_version()


if __name__ == "__main__":
    asyncio.run(main())
