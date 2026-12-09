#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Validate a deck spec (and optionally the generated PPTX).

Exit code 0 = no errors (warnings allowed); 1 = errors found.

Usage:
    python validate_deck.py --spec ../templates/deck-spec.example.json
    python validate_deck.py --spec deck.json --pptx out/deck.pptx
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
DEFAULT_TOKENS = SKILL_DIR / "templates" / "design-tokens.json"
TYPES = {
    "cover",
    "section",
    "kpi",
    "cards",
    "steps",
    "table",
    "figure",
    "formula",
    "evaluation",
    "list",
}


class Report:
    def __init__(self):
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.info: list[str] = []

    def error(self, msg):
        self.errors.append(msg)

    def warn(self, msg):
        self.warnings.append(msg)

    def note(self, msg):
        self.info.append(msg)


def text_of(value) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "".join(text_of(v) for v in value)
    if isinstance(value, dict):
        skip = {"speaker_note", "note", "source", "image", "type"}
        return "".join(text_of(v) for k, v in value.items() if k not in skip)
    return ""


def validate(spec: dict, spec_path: Path, tokens: dict, report: Report):
    limits = tokens.get("limits", {})
    meta = spec.get("meta", {})
    slides = spec.get("slides", [])
    if not meta.get("title"):
        report.error("meta.title 缺失")
    if not slides:
        report.error("slides 为空")
        return
    if slides[0].get("type") != "cover":
        report.warn("第一个页面不是 cover")
    if len(slides) < 12:
        report.warn(f"总页数 {len(slides)} < 12，可能不足以讲清一篇论文")
    if len(slides) > 40:
        report.warn(f"总页数 {len(slides)} > 40，建议拆成两份")
    section_count = sum(1 for s in slides if s.get("type") == "section")
    if section_count == 0:
        report.warn("没有 section 页，缺少视觉节奏")
    elif section_count not in (3, 4, 5):
        report.warn(f"section 页数量为 {section_count}，常见为 4")
    if not any(s.get("speaker_note") for s in slides):
        report.warn("全部页面都没有 speaker_note，换人讲时容易变成念页面")

    for idx, slide in enumerate(slides, start=1):
        kind = slide.get("type")
        where = f"第 {idx} 页（{kind}）"
        if kind not in TYPES:
            report.error(f"{where}：不支持的 type")
            continue
        if kind == "cover":
            continue
        title = slide.get("title", "")
        if not title:
            report.error(f"{where}：title 缺失")
        else:
            if len(title) > limits.get("max_title_chars", 26):
                report.warn(f"{where}：标题 {len(title)} 字，超过 {limits.get('max_title_chars', 26)} 字，考虑拆页")
            if len(title) > 40:
                report.error(f"{where}：标题 {len(title)} 字，必然换行溢出")
        lead = slide.get("lead", "")
        if len(lead) > limits.get("max_lead_chars", 90):
            report.warn(f"{where}：lead {len(lead)} 字，超过 {limits.get('max_lead_chars', 90)} 字")
        if len(lead) > 180:
            report.error(f"{where}：lead 过长（{len(lead)} 字），应降为正文或拆页")

        if kind not in ("section", "cover"):
            chars = len(re.sub(r"\s", "", text_of(slide)))
            if chars > limits.get("hard_max_chars_per_content_page", 670):
                report.error(f"{where}：文字 {chars} 字，超过硬上限 {limits.get('hard_max_chars_per_content_page', 670)}")
            elif chars > limits.get("max_chars_per_content_page", 450):
                report.warn(f"{where}：文字 {chars} 字，超过建议上限 {limits.get('max_chars_per_content_page', 450)}")

        if kind == "kpi":
            kpis = slide.get("kpis", [])
            if not 1 <= len(kpis) <= 3:
                report.error(f"{where}：KPI 数量应在 1–3，当前 {len(kpis)}")
            for k in kpis:
                if not k.get("value") or not k.get("label"):
                    report.error(f"{where}：KPI 缺少 value 或 label")
        elif kind == "cards":
            cards = slide.get("cards", [])
            if not 2 <= len(cards) <= 4:
                report.error(f"{where}：卡片数量应在 2–4，当前 {len(cards)}")
            for c in cards:
                if not c.get("title") or not c.get("body"):
                    report.error(f"{where}：卡片缺少 title 或 body")
                if len(c.get("body", "")) > 120:
                    report.warn(f"{where}：卡片「{c.get('title','')}」正文过长（{len(c['body'])} 字）")
        elif kind == "steps":
            steps = slide.get("steps", [])
            if not 2 <= len(steps) <= 5:
                report.error(f"{where}：步骤数量应在 2–5，当前 {len(steps)}")
            if not slide.get("output"):
                report.warn(f"{where}：steps 页缺少 output（输出/代价）")
        elif kind == "table":
            table = slide.get("table", {})
            headers = table.get("headers", [])
            rows = table.get("rows", [])
            if not 2 <= len(headers) <= limits.get("max_table_cols", 6):
                report.error(f"{where}：表头列数 {len(headers)}，应在 2–{limits.get('max_table_cols', 6)}")
            if len(rows) > limits.get("max_table_rows", 8):
                report.error(f"{where}：表格行数 {len(rows)} 超过 {limits.get('max_table_rows', 8)}")
            for ri, row in enumerate(rows):
                if len(row) != len(headers):
                    report.error(f"{where}：第 {ri+1} 行有 {len(row)} 列，表头为 {len(headers)} 列")
            for pair in table.get("highlight", []):
                if len(pair) != 2:
                    report.error(f"{where}：highlight 应为 [行,列]")
                    continue
                r, c = pair
                if not (0 <= r < len(rows) and 0 <= c < len(headers)):
                    report.error(f"{where}：highlight {pair} 越界")
            if len(table.get("observations", [])) > limits.get("max_observations", 3):
                report.error(f"{where}：观察点超过 {limits.get('max_observations', 3)} 条")
            if not table.get("caption"):
                report.warn(f"{where}：表格缺少 caption/数据来源")
        elif kind == "figure":
            image = slide.get("image", "")
            if not image:
                report.error(f"{where}：figure 缺少 image")
            elif not (spec_path.parent / image).resolve().exists() and not image.startswith("data:"):
                report.error(f"{where}：图片不存在 {image}")
            if not slide.get("caption"):
                report.warn(f"{where}：figure 缺少 caption")
            if not slide.get("guide"):
                report.warn(f"{where}：figure 缺少 guide（这张图要看什么）")
            if len(slide.get("guide", [])) > 3:
                report.warn(f"{where}：guide 超过 3 条，建议收敛")
        elif kind == "formula":
            if not slide.get("formula"):
                report.error(f"{where}：formula 缺失")
            if len(slide.get("symbols", [])) < 2:
                report.warn(f"{where}：公式页符号解释少于 2 个")
        elif kind == "evaluation":
            items = slide.get("items", [])
            if not 1 <= len(items) <= 6:
                report.error(f"{where}：评价条目应在 1–6，当前 {len(items)}")
            hi = slide.get("highlight")
            if hi is not None and not (0 <= hi < len(items)):
                report.error(f"{where}：highlight {hi} 越界")
            if len(items) > 4:
                report.warn(f"{where}：评价条目 {len(items)} 条，2×2 版面只显示前 4 条")
        elif kind == "list":
            bullets = slide.get("bullets", [])
            if not bullets:
                report.error(f"{where}：list 缺少 bullets")
            if len(bullets) > 8:
                report.warn(f"{where}：bullets {len(bullets)} 条，可能过密")
        elif kind == "section":
            if not slide.get("number"):
                report.warn(f"{where}：section 缺少 number，将自动使用页序")
            if len(title) > 18:
                report.warn(f"{where}：章节标题 {len(title)} 字，可能过长")

    sections = [s for s in slides if s.get("type") == "section"]
    nums = []
    for s in sections:
        if s.get("number") and str(s["number"]).isdigit():
            nums.append(int(s["number"]))
    if nums and nums != list(range(1, len(nums) + 1)):
        report.warn(f"section 编号不连续：{nums}")


def validate_pptx(path: Path, tokens: dict, report: Report):
    try:
        from pptx import Presentation
        from pptx.util import Pt  # noqa: F401
    except Exception as exc:  # pragma: no cover
        report.warn(f"无法导入 python-pptx，跳过 PPTX 检查：{exc}")
        return
    prs = Presentation(str(path))
    font = tokens.get("font", "微软雅黑")
    min_pt = 999
    fonts = {}
    for idx, slide in enumerate(prs.slides, start=1):
        chars = 0
        pictures = 0
        tables = 0
        for shape in slide.shapes:
            if shape.shape_type == 13:
                pictures += 1
            if getattr(shape, "has_table", False) and shape.has_table:
                tables += 1
            if not getattr(shape, "has_text_frame", False) or not shape.has_text_frame:
                continue
            for para in shape.text_frame.paragraphs:
                for run in para.runs:
                    chars += len(re.sub(r"\s", "", run.text))
                    if run.font.name:
                        fonts[run.font.name] = fonts.get(run.font.name, 0) + 1
                    if run.font.size:
                        min_pt = min(min_pt, run.font.size.pt)
        if pictures > 1:
            report.warn(f"PPTX 第 {idx} 页有 {pictures} 张图片，超过 1 张")
        if tables > 1:
            report.warn(f"PPTX 第 {idx} 页有 {tables} 个表格，超过 1 个")
        if chars > tokens.get("limits", {}).get("hard_max_chars_per_content_page", 670):
            report.warn(f"PPTX 第 {idx} 页文字 {chars} 字，偏密")
    report.note(f"PPTX 共 {len(prs.slides)} 页；字体使用：{fonts or '无'}")
    if fonts and font not in fonts:
        report.warn(f"PPTX 未使用预期字体 {font}：{sorted(fonts)}")
    if min_pt < tokens.get("limits", {}).get("min_font_pt", 9):
        report.warn(f"PPTX 最小字号 {min_pt}pt，低于 {tokens.get('limits', {}).get('min_font_pt', 9)}pt")


def main():
    parser = argparse.ArgumentParser(description="Validate a deck spec and optional PPTX")
    parser.add_argument("--spec", required=True)
    parser.add_argument("--pptx")
    parser.add_argument("--tokens", default=str(DEFAULT_TOKENS))
    args = parser.parse_args()
    spec_path = Path(args.spec).resolve()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    tokens = json.loads(Path(args.tokens).read_text(encoding="utf-8"))
    report = Report()
    validate(spec, spec_path, tokens, report)
    if args.pptx:
        validate_pptx(Path(args.pptx).resolve(), tokens, report)
    for line in report.info:
        print("INFO:", line)
    for line in report.warnings:
        print("WARN:", line)
    for line in report.errors:
        print("ERROR:", line)
    print(
        f"RESULT: {len(report.errors)} error(s), {len(report.warnings)} warning(s), "
        f"{len(spec.get('slides', []))} slide(s)"
    )
    raise SystemExit(1 if report.errors else 0)


if __name__ == "__main__":
    main()
