#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build an editable PPTX deck from a deck-spec JSON.

This is the project-local generator. It reproduces the visual language extracted
from the 12.05 group-meeting decks (see templates/design-tokens.json) and does
not modify or depend on the upstream ppt-master installation at runtime.

Usage:
    python build_deck.py --spec ../templates/deck-spec.example.json --out ../out/example.pptx
"""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

SKILL_DIR = Path(__file__).resolve().parent.parent
DEFAULT_TOKENS = SKILL_DIR / "templates" / "design-tokens.json"


def load_json(path: Path):
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def rgb(value: str) -> RGBColor:
    value = value.lstrip("#")
    return RGBColor(int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


class DeckBuilder:
    def __init__(self, spec: dict, tokens: dict, spec_path: Path):
        self.spec = spec
        self.meta = spec.get("meta", {})
        self.tokens = tokens
        self.colors = {k: rgb(v) for k, v in tokens["colors"].items()}
        self.font = tokens.get("font", "微软雅黑")
        self.g = tokens["grid"]
        self.t = tokens["type_scale"]
        self.limits = tokens.get("limits", {})
        self.spec_path = spec_path
        self.prs = Presentation()
        self.prs.slide_width = Inches(tokens["canvas"]["width_in"])
        self.prs.slide_height = Inches(tokens["canvas"]["height_in"])
        self.blank = self.prs.slide_layouts[6]

    # ---------- primitives ----------
    def _new(self):
        return self.prs.slides.add_slide(self.blank)

    def _bg(self, slide, color):
        shape = slide.shapes.add_shape(
            MSO_SHAPE.RECTANGLE, 0, 0, self.prs.slide_width, self.prs.slide_height
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = color
        shape.line.fill.background()
        shape.shadow.inherit = False

    def _rect(self, slide, x, y, w, h, fill=None, line=None, shape=MSO_SHAPE.RECTANGLE):
        item = slide.shapes.add_shape(
            shape, Inches(x), Inches(y), Inches(w), Inches(h)
        )
        if fill is None:
            item.fill.background()
        else:
            item.fill.solid()
            item.fill.fore_color.rgb = fill
        if line is None:
            item.line.fill.background()
        else:
            item.line.color.rgb = line
            item.line.width = Pt(0.75)
        item.shadow.inherit = False
        return item

    def _line(self, slide, x1, y1, x2, y2, color=None, width=0.75):
        from pptx.enum.shapes import MSO_CONNECTOR

        line = slide.shapes.add_connector(
            MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2)
        )
        line.line.color.rgb = color or self.colors["LINE"]
        line.line.width = Pt(width)
        return line

    @staticmethod
    def _set_east_asian(run, font_name):
        rpr = run._r.get_or_add_rPr()
        for tag in ("a:ea", "a:cs"):
            node = rpr.find(qn(tag))
            if node is None:
                node = rpr.makeelement(qn(tag), {})
                rpr.append(node)
            node.set("typeface", font_name)

    def _style_run(self, run, size, color, bold=False, font=None):
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.color.rgb = color
        name = font or self.font
        run.font.name = name
        self._set_east_asian(run, name)

    def _text(
        self,
        slide,
        x,
        y,
        w,
        h,
        text,
        size=None,
        color=None,
        bold=False,
        align=PP_ALIGN.LEFT,
        anchor=MSO_ANCHOR.TOP,
        font=None,
        line_spacing=1.15,
        margins=(0, 0, 0, 0),
    ):
        box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        frame = box.text_frame
        frame.word_wrap = True
        frame.vertical_anchor = anchor
        frame.margin_left = Inches(margins[0])
        frame.margin_right = Inches(margins[1])
        frame.margin_top = Inches(margins[2])
        frame.margin_bottom = Inches(margins[3])
        lines = str(text).split("\n")
        for i, line in enumerate(lines):
            para = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
            para.alignment = align
            para.line_spacing = line_spacing
            run = para.add_run()
            run.text = line
            self._style_run(
                run,
                size if size is not None else self.t["body"],
                color if color is not None else self.colors["GRAY"],
                bold,
                font,
            )
        return box

    def _fit_size(self, text, base, minimum, width, height, spacing=1.35):
        size = float(base)
        while size > minimum:
            cpl = max(1.0, (width * 72.0) / (size * 0.98))
            lines = max(1, math.ceil(len(str(text)) / cpl))
            need = lines * size * spacing / 72.0
            if need <= height:
                return round(size, 1)
            size -= 0.5
        return float(minimum)

    # ---------- shared blocks ----------
    def _title_block(self, slide, spec, dark=False):
        kicker = spec.get("kicker", "")
        title = spec.get("title", "")
        lead = spec.get("lead", "")
        if kicker:
            self._rect(slide, self.g["x0"], 0.44, 0.17, 0.17, self.colors["ACC"])
            self._text(
                slide,
                1.17,
                self.g["kicker_top"],
                9.6,
                0.28,
                kicker,
                size=self.t["kicker"],
                color=self.colors["ACC"] if dark else self.colors["GRAY2"],
                bold=True,
            )
        if title:
            size = self._fit_size(
                title, self.t["page_title"], 20, self.g["content_width"], self.g["title_height"]
            )
            self._text(
                slide,
                self.g["x0"],
                self.g["title_top"],
                self.g["content_width"],
                self.g["title_height"],
                title,
                size=size,
                color=self.colors["WHITE"] if dark else self.colors["INK"],
                bold=True,
                line_spacing=1.0,
            )
        if lead:
            lead_size = self._fit_size(
                lead, self.t["lead"], 11, self.g["content_width"], self.g["lead_height"], spacing=1.3
            )
            self._text(
                slide,
                self.g["x0"],
                self.g["lead_top"],
                self.g["content_width"],
                self.g["lead_height"],
                lead,
                size=lead_size,
                color=self.colors["GRAY3"] if not dark else self.colors["TEAL_L"],
                line_spacing=1.15,
            )
        if not dark:
            self._line(
                slide,
                self.g["x0"],
                1.40,
                self.g["x0"] + self.g["content_width"],
                1.40,
                self.colors["LINE"],
                0.75,
            )

    def _footer(self, slide, index, dark=False, show_page=True):
        footer = self.meta.get("footer") or self.meta.get("title", "")
        color = self.colors["C6D5E2"] if dark else self.colors["GRAY2"]
        if footer:
            self._text(
                slide,
                self.g["x0"],
                self.g["footer_top"],
                9.4,
                self.g["footer_height"],
                footer,
                size=self.t["footer"],
                color=color,
            )
        if not show_page:
            return
        page_no = f"{index + 1:02d}"
        self._text(
            slide,
            self.g["page_no_left"],
            self.g["footer_top"],
            self.g["page_no_width"],
            self.g["footer_height"],
            page_no,
            size=self.t["footer"],
            color=color,
            bold=True,
            align=PP_ALIGN.RIGHT,
        )

    def _note(self, slide, text, y=6.42, h=0.55):
        if not text:
            return
        box = self._rect(slide, self.g["x0"], y, self.g["content_width"], h, self.colors["BG"])
        self._text(
            slide,
            self.g["x0"] + 0.16,
            y + 0.08,
            self.g["content_width"] - 0.32,
            h - 0.16,
            text,
            size=9.5,
            color=self.colors["GRAY3"],
            anchor=MSO_ANCHOR.MIDDLE,
        )
        return box

    # ---------- page types ----------
    def cover(self, slide, spec):
        self._bg(slide, self.colors["INK"])
        self._rect(slide, 0, 0, 0.30, 7.5, self.colors["ACC"])
        for x, y, d in ((10.8, 1.8, 3.0), (8.4, -1.0, 4.8), (8.5, 3.3, 2.0)):
            ring = slide.shapes.add_shape(
                MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d)
            )
            ring.fill.background()
            ring.line.color.rgb = self.colors["INK3"]
            ring.line.width = Pt(1.0)
            ring.shadow.inherit = False
        kicker = spec.get("kicker") or self.meta.get("venue", "")
        if kicker:
            self._text(slide, 1.45, 1.2, 9.0, 0.3, kicker, 10.5, self.colors["ACC"], True)
        title = self.meta.get("title", "")
        size = self._fit_size(title, self.t["cover_title"], self.t["cover_title_min"], 9.4, 0.9, 1.1)
        self._text(slide, 1.45, 1.7, 9.4, 0.9, title, size, self.colors["WHITE"], True, line_spacing=1.0)
        subtitle = self.meta.get("subtitle", "")
        if subtitle:
            self._text(
                slide, 1.45, 2.62, 9.6, 0.85, subtitle, self.t["cover_subtitle"], rgb("#C6D5E2"), False
            )
        self._rect(slide, 1.5, 3.6, 1.4, 0.05, self.colors["ACC"])
        zh_title = self.meta.get("zh_title") or self.meta.get("subtitle", "")
        if zh_title:
            self._text(slide, 1.45, 3.85, 9.2, 0.7, zh_title, 31, self.colors["WHITE"], True)
        authors = self.meta.get("authors", "")
        if authors:
            self._text(slide, 1.45, 6.15, 10.2, 0.85, authors, 10.5, rgb("#B7C6D4"))
        self._footer(slide, 0, dark=True, show_page=False)

    def section(self, slide, spec, index):
        self._bg(slide, self.colors["INK"])
        number = str(spec.get("number") or f"{index:02d}")
        self._text(slide, 1.5, 1.55, 4.0, 1.65, number, self.t["section_number"], self.colors["ACC"], True, line_spacing=1.0)
        title = spec.get("title", "")
        size = self._fit_size(title, self.t["section_title"], 24, 9.6, 0.9, 1.15)
        self._text(slide, 1.55, 3.35, 9.6, 0.9, title, size, self.colors["WHITE"], True)
        if spec.get("lead"):
            self._text(slide, 1.55, 4.3, 9.8, 0.8, spec["lead"], 14, rgb("#C6D5E2"))
        self._footer(slide, index, dark=True)

    def kpi(self, slide, spec, index):
        self._title_block(slide, spec)
        cards = spec.get("kpis", [])
        n = len(cards)
        gap = 0.39
        width = (self.g["content_width"] - gap * (n - 1)) / max(1, n)
        accents = ["ACC", "TEAL", "ACC"]
        for i, card in enumerate(cards):
            x = self.g["x0"] + i * (width + gap)
            self._rect(slide, x, 2.12, width, 1.6, self.colors["BG"])
            self._rect(slide, x, 2.12, 0.06, 1.6, self.colors[accents[i % 3]])
            color = self.colors[accents[i % 3]]
            value = card.get("value", "")
            unit = card.get("unit", "")
            self._text(slide, x + 0.28, 2.28, width - 0.45, 0.6, value, 27, color, True)
            if unit:
                self._text(
                    slide,
                    x + 0.28 + min(2.1, 0.22 * len(value)),
                    2.42,
                    width - 2.3,
                    0.36,
                    unit,
                    13,
                    self.colors["GRAY2"],
                )
            self._text(slide, x + 0.28, 2.98, width - 0.5, 0.3, card.get("label", ""), 10.8, self.colors["INK"], True)
            if card.get("sub"):
                self._text(slide, x + 0.28, 3.28, width - 0.5, 0.3, card["sub"], 9.2, self.colors["GRAY3"])
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def cards(self, slide, spec, index):
        self._title_block(slide, spec)
        cards = spec.get("cards", [])
        n = len(cards)
        top = 2.0
        if n <= 3:
            gap = 0.43
            width = (self.g["content_width"] - gap * (n - 1)) / n
            height = 3.6
            positions = [(self.g["x0"] + i * (width + gap), top, width, height) for i in range(n)]
        else:
            gap = 0.35
            width = (self.g["content_width"] - gap) / 2
            height = 1.85
            positions = [
                (self.g["x0"] + (i % 2) * (width + gap), top + (i // 2) * (height + 0.28), width, height)
                for i in range(n)
            ]
        for card, (x, y, w, h) in zip(cards, positions):
            accent = card.get("accent", "ACC")
            self._rect(slide, x, y, w, h, self.colors["BG"])
            self._rect(slide, x, y, 0.06, h, self.colors[accent])
            self._text(slide, x + 0.25, y + 0.2, w - 0.45, 0.4, card.get("title", ""), 12.2, self.colors["INK"], True)
            body_size = self._fit_size(card.get("body", ""), 11, 9.5, w - 0.5, h - 0.8, 1.35)
            self._text(slide, x + 0.25, y + 0.72, w - 0.45, h - 0.85, card.get("body", ""), body_size, self.colors["GRAY"])
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def steps(self, slide, spec, index):
        self._title_block(slide, spec)
        steps = spec.get("steps", [])
        n = max(1, len(steps))
        left_w = 6.9
        top, bottom = 2.02, 5.75
        gap = (bottom - top) / n
        self._line(slide, 1.0, top + 0.15, 1.0, bottom - 0.15, self.colors["LINE"], 1.0)
        for i, step in enumerate(steps):
            cy = top + i * gap
            self._rect(slide, 0.9, cy + 0.02, 0.22, 0.22, self.colors["ACC"], shape=MSO_SHAPE.OVAL)
            self._text(slide, 1.32, cy - 0.03, left_w - 0.5, 0.32, step.get("head", ""), 12, self.colors["INK"], True)
            self._text(slide, 1.32, cy + 0.3, left_w - 0.6, gap - 0.3, step.get("body", ""), 10.8, self.colors["GRAY"])
        if spec.get("output"):
            x, y, w, h = 8.25, 2.02, 4.2, 3.55
            self._rect(slide, x, y, w, h, self.colors["BG"])
            self._rect(slide, x, y, w, 0.06, self.colors["ACC"])
            self._text(slide, x + 0.25, y + 0.2, w - 0.5, 0.35, "输出 / 代价", 11.5, self.colors["ACC"], True)
            self._text(slide, x + 0.25, y + 0.62, w - 0.5, h - 0.8, spec["output"], 11, self.colors["GRAY"], line_spacing=1.3)
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def table(self, slide, spec, index):
        self._title_block(slide, spec)
        data = spec.get("table", {})
        headers = data.get("headers", [])
        rows = data.get("rows", [])
        observations = data.get("observations", [])
        table_w = 8.25 if observations else self.g["content_width"]
        n_rows = len(rows) + 1
        n_cols = max(1, len(headers))
        row_h = min(0.56, 4.05 / max(1, n_rows))
        shape = slide.shapes.add_table(
            n_rows, n_cols, Inches(self.g["x0"]), Inches(2.0), Inches(table_w), Inches(row_h * n_rows)
        )
        table = shape.table
        if n_cols > 1:
            first = min(2.5, table_w * 0.28)
            rest = (table_w - first) / (n_cols - 1)
            for c in range(n_cols):
                table.columns[c].width = Inches(first if c == 0 else rest)
        for c, text in enumerate(headers):
            cell = table.cell(0, c)
            cell.fill.solid()
            cell.fill.fore_color.rgb = self.colors["INK"]
            cell.margin_left = Inches(0.08)
            cell.margin_right = Inches(0.06)
            cell.margin_top = Inches(0.04)
            cell.margin_bottom = Inches(0.04)
            frame = cell.text_frame
            frame.word_wrap = True
            para = frame.paragraphs[0]
            para.alignment = PP_ALIGN.LEFT if c == 0 else PP_ALIGN.CENTER
            run = para.add_run()
            run.text = str(text)
            self._style_run(run, 10.5, self.colors["WHITE"], True)
        highlights = {tuple(pair) for pair in data.get("highlight", []) if len(pair) == 2}
        for r, row in enumerate(rows, start=1):
            for c in range(n_cols):
                text = row[c] if c < len(row) else ""
                cell = table.cell(r, c)
                cell.fill.solid()
                cell.fill.fore_color.rgb = self.colors["BG"] if r % 2 == 0 else self.colors["WHITE"]
                cell.margin_left = Inches(0.08)
                cell.margin_right = Inches(0.06)
                cell.margin_top = Inches(0.03)
                cell.margin_bottom = Inches(0.03)
                cell.vertical_anchor = MSO_ANCHOR.MIDDLE
                frame = cell.text_frame
                frame.word_wrap = True
                para = frame.paragraphs[0]
                para.alignment = PP_ALIGN.LEFT if c == 0 else PP_ALIGN.CENTER
                run = para.add_run()
                run.text = str(text)
                hot = (r - 1, c) in highlights
                self._style_run(
                    run,
                    10.2,
                    self.colors["ACC"] if hot else self.colors["GRAY"],
                    hot,
                )
        caption = data.get("caption")
        if caption:
            self._text(slide, self.g["x0"], 2.0 + row_h * n_rows + 0.12, table_w, 0.4, caption, 9, self.colors["GRAY3"])
        if observations:
            x, y, w = 9.32, 2.0, 3.18
            for i, obs in enumerate(observations[:3]):
                oy = y + i * 1.23
                self._text(slide, x, oy, w, 0.3, obs.get("head", ""), 11, self.colors["ACC"], True)
                self._text(slide, x, oy + 0.3, w, 0.85, obs.get("body", ""), 9.8, self.colors["GRAY"])
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def _image_size(self, path: Path):
        try:
            from PIL import Image

            with Image.open(path) as im:
                return im.size
        except Exception:
            return (1600, 900)

    def figure(self, slide, spec, index):
        self._title_block(slide, spec)
        path = (self.spec_path.parent / spec.get("image", "")).resolve()
        guide = spec.get("guide", [])
        box_x, box_y, box_w, box_h = 0.85, 1.98, 7.3 if guide else 11.63, 4.35
        if path.exists():
            iw, ih = self._image_size(path)
            ratio = iw / ih if ih else 16 / 9
            width, height = box_w, box_w / ratio
            if height > box_h:
                height, width = box_h, box_h * ratio
            x = box_x + (box_w - width) / 2
            y = box_y + (box_h - height) / 2
            slide.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(width), Inches(height))
        else:
            self._rect(slide, box_x, box_y, box_w, box_h, self.colors["BG"], self.colors["LINE"])
            self._text(slide, box_x + 0.3, box_y + box_h / 2 - 0.2, box_w - 0.6, 0.4, f"图片缺失：{path}", 11, self.colors["ACC"], True)
        caption = spec.get("caption")
        if caption:
            self._text(slide, box_x, 6.42, box_w, 0.3, caption, 9, self.colors["GRAY3"])
        if guide:
            x, y, w = 8.45, 2.0, 4.0
            for i, item in enumerate(guide[:3]):
                oy = y + i * 1.22
                self._text(slide, x, oy, w, 0.3, item.get("head", ""), 11.2, self.colors["ACC"], True)
                self._text(slide, x, oy + 0.3, w, 0.82, item.get("body", ""), 10.2, self.colors["GRAY"])
            if spec.get("note"):
                self._rect(slide, x, 5.55, w, 0.95, self.colors["BG"])
                self._text(slide, x + 0.15, 5.63, w - 0.3, 0.8, "提醒：" + spec["note"], 9, self.colors["GRAY3"])
        else:
            self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def formula(self, slide, spec, index):
        self._title_block(slide, spec)
        formula = spec.get("formula", "")
        fsize = self._fit_size(formula, 24, 16, 10.9, 0.95, 1.1)
        self._rect(slide, self.g["x0"], 2.0, self.g["content_width"], 1.35, self.colors["BG"])
        self._text(
            slide,
            self.g["x0"] + 0.3,
            2.0,
            self.g["content_width"] - 0.6,
            1.35,
            formula,
            fsize,
            self.colors["INK"],
            True,
            align=PP_ALIGN.CENTER,
            anchor=MSO_ANCHOR.MIDDLE,
        )
        symbols = spec.get("symbols", [])
        if symbols:
            cols = 2
            gap = 0.3
            width = (self.g["content_width"] - gap) / cols
            for i, sym in enumerate(symbols[:6]):
                x = self.g["x0"] + (i % cols) * (width + gap)
                y = 3.65 + (i // cols) * 0.95
                self._rect(slide, x, y, width, 0.8, self.colors["WHITE"], self.colors["LINE"])
                self._text(slide, x + 0.18, y + 0.1, 1.15, 0.55, sym.get("symbol", ""), 15, self.colors["ACC"], True, anchor=MSO_ANCHOR.MIDDLE)
                self._text(slide, x + 1.4, y + 0.1, width - 1.55, 0.6, sym.get("meaning", ""), 10.5, self.colors["GRAY"], anchor=MSO_ANCHOR.MIDDLE)
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def evaluation(self, slide, spec, index):
        self._title_block(slide, spec)
        items = spec.get("items", [])
        highlight = spec.get("highlight", -1)
        positions = [
            (0.85, 2.0, 5.42, 1.62),
            (6.36, 2.0, 5.42, 1.62),
            (0.85, 3.82, 5.42, 1.62),
            (6.36, 3.82, 5.42, 1.62),
        ]
        for i, item in enumerate(items[:4]):
            x, y, w, h = positions[i]
            hot = i == highlight
            self._rect(slide, x, y, w, h, self.colors["ACC_W"] if hot else self.colors["BG"])
            if hot:
                self._rect(slide, x, y, 0.06, h, self.colors["ACC"])
            head = re.sub(r"^\s*\d{1,2}\s*[.、:]?\s*", "", item.get("head", ""))
            self._text(slide, x + 0.22, y + 0.28, 0.75, 0.6, f"{i + 1:02d}", 24, self.colors["ACC"], True)
            self._text(slide, x + 1.0, y + 0.24, w - 1.2, 0.35, head, 11.5, self.colors["INK"], True)
            body_size = self._fit_size(item.get("body", ""), 10, 9, w - 1.25, h - 0.65, 1.3)
            self._text(slide, x + 1.0, y + 0.62, w - 1.2, h - 0.75, item.get("body", ""), body_size, self.colors["GRAY"])
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    def list_page(self, slide, spec, index):
        self._title_block(slide, spec)
        bullets = spec.get("bullets", [])
        columns = int(spec.get("columns", 2 if len(bullets) > 3 else 1))
        width = (self.g["content_width"] - 0.4 * (columns - 1)) / columns
        per_col = math.ceil(len(bullets) / columns) if bullets else 1
        for i, text in enumerate(bullets):
            col = i // per_col
            row = i % per_col
            x = self.g["x0"] + col * (width + 0.4)
            y = 2.05 + row * 0.8
            self._rect(slide, x + 0.02, y + 0.1, 0.12, 0.12, self.colors["ACC"], shape=MSO_SHAPE.OVAL)
            self._text(slide, x + 0.3, y, width - 0.35, 0.7, text, 11, self.colors["GRAY"])
        self._note(slide, spec.get("note"))
        self._footer(slide, index)

    # ---------- build ----------
    def build(self, output: Path):
        for index, spec in enumerate(self.spec.get("slides", [])):
            kind = spec.get("type", "cards")
            slide = self._new()
            if kind == "cover":
                self.cover(slide, spec)
            elif kind == "section":
                self.section(slide, spec, index)
            elif kind == "kpi":
                self.kpi(slide, spec, index)
            elif kind == "cards":
                self.cards(slide, spec, index)
            elif kind == "steps":
                self.steps(slide, spec, index)
            elif kind == "table":
                self.table(slide, spec, index)
            elif kind == "figure":
                self.figure(slide, spec, index)
            elif kind == "formula":
                self.formula(slide, spec, index)
            elif kind == "evaluation":
                self.evaluation(slide, spec, index)
            elif kind == "list":
                self.list_page(slide, spec, index)
            else:
                raise ValueError(f"Unsupported slide type: {kind}")
            note = spec.get("speaker_note")
            if note:
                slide.notes_slide.notes_text_frame.text = note
        output.parent.mkdir(parents=True, exist_ok=True)
        self.prs.save(str(output))
        return output


def main():
    parser = argparse.ArgumentParser(description="Build a PPTX deck from a deck-spec JSON")
    parser.add_argument("--spec", required=True, help="deck-spec JSON path")
    parser.add_argument("--out", help="output .pptx path")
    parser.add_argument("--tokens", default=str(DEFAULT_TOKENS), help="design tokens JSON")
    args = parser.parse_args()
    spec_path = Path(args.spec).resolve()
    spec = load_json(spec_path)
    tokens = load_json(Path(args.tokens).resolve())
    basename = spec.get("meta", {}).get("output_basename") or spec.get("meta", {}).get("title", "deck")
    out = Path(args.out) if args.out else spec_path.parent / f"{basename}.pptx"
    builder = DeckBuilder(spec, tokens, spec_path)
    builder.build(out)
    print(f"OK: {len(spec.get('slides', []))} slides -> {out}")


if __name__ == "__main__":
    main()
