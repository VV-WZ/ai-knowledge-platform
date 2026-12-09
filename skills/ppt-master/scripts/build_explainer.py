#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build a single-file interactive explainer (HTML) from a deck-spec JSON.

The output works offline: CSS/JS are inline and figures are embedded as data
URIs by default. It supports keyboard paging, a clickable TOC, deep links
(#p3), fullscreen, image zoom, local annotations and a Q&A hook
(window.ExplainerQA.ask or the `explainer:ask` event) for site integration.
"""

from __future__ import annotations

import argparse
import base64
import copy
import html as html_lib
import json
import mimetypes
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
DEFAULT_TEMPLATE = SKILL_DIR / "templates" / "explainer.template.html"
MAX_EMBED_BYTES = 8 * 1024 * 1024


def embed_images(spec: dict, spec_dir: Path) -> tuple[dict, list[str]]:
    data = copy.deepcopy(spec)
    warnings: list[str] = []
    for slide in data.get("slides", []):
        if slide.get("type") != "figure":
            continue
        rel = slide.get("image", "")
        if not rel:
            continue
        path = (spec_dir / rel).resolve()
        if not path.exists():
            warnings.append(f"图片缺失：{path}")
            continue
        size = path.stat().st_size
        if size > MAX_EMBED_BYTES:
            warnings.append(f"图片超过 {MAX_EMBED_BYTES // (1024*1024)} MB，保留相对路径：{rel}")
            continue
        mime = mimetypes.guess_type(path.name)[0] or "image/png"
        payload = base64.b64encode(path.read_bytes()).decode("ascii")
        slide["image"] = f"data:{mime};base64,{payload}"
    return data, warnings


def json_for_script(data: dict) -> str:
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return (
        text.replace("</", "<\\/")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def build(spec_path: Path, out_path: Path, template_path: Path, embed: bool = True) -> list[str]:
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    warnings: list[str] = []
    if embed:
        spec, warnings = embed_images(spec, spec_path.parent)
    template = template_path.read_text(encoding="utf-8")
    title = spec.get("meta", {}).get("zh_title") or spec.get("meta", {}).get("title", "解读")
    payload = json_for_script(spec)
    html = template.replace("__DECK_TITLE__", html_lib.escape(str(title))).replace(
        "__DECK_JSON__", payload
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    return warnings


def main():
    parser = argparse.ArgumentParser(description="Build a single-file interactive explainer HTML")
    parser.add_argument("--spec", required=True)
    parser.add_argument("--out", help="output .html path")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    parser.add_argument("--no-embed-images", action="store_true")
    args = parser.parse_args()
    spec_path = Path(args.spec).resolve()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    base = spec.get("meta", {}).get("output_basename") or spec.get("meta", {}).get("title", "explainer")
    out = Path(args.out) if args.out else spec_path.parent / f"{base}.html"
    warnings = build(spec_path, out, Path(args.template).resolve(), not args.no_embed_images)
    print(f"OK: {len(spec.get('slides', []))} slides -> {out}")
    for w in warnings:
        print("WARN:", w)


if __name__ == "__main__":
    main()
