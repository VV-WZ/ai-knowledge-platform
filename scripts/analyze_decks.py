import json
import os
import re
import sys
from collections import Counter, defaultdict

from pptx import Presentation
from pptx.util import Emu
from pptx.enum.dml import MSO_THEME_COLOR

DECKS = {
    'MCOP': r'C:\Users\20988\Desktop\12.05组会\工作\MCOP_多无人机协同占用预测.pptx',
    'MSRS-SLAM': r'C:\Users\20988\Desktop\12.05组会\工作\MSRS-SLAM_多无人机实时稠密建图.pptx',
    'Swarm-Tracker': r'C:\Users\20988\Desktop\12.05组会\工作\Swarm-Tracker_机群可见性协同跟踪.pptx',
}
OUT = r'd:\快速入门\docs\reference-analysis\_data'
os.makedirs(OUT, exist_ok=True)


def color_name(fmt):
    try:
        if fmt.type is None:
            return None
        if fmt.type == 1:  # solid
            c = fmt.fore_color
            try:
                if c.rgb is not None:
                    return '#' + str(c.rgb)
            except Exception:
                pass
            try:
                if c.theme_color is not None:
                    return 'theme:' + str(c.theme_color)
            except Exception:
                pass
            return 'solid'
        return 'type:' + str(fmt.type)
    except Exception:
        return None


def iter_shapes(shapes):
    for sh in shapes:
        yield sh
        if sh.shape_type == 6:  # group
            yield from iter_shapes(sh.shapes)


def font_info(run):
    f = run.font
    out = {}
    try:
        if f.size is not None:
            out['size'] = round(f.size.pt, 1)
    except Exception:
        pass
    try:
        if f.bold is not None:
            out['bold'] = bool(f.bold)
    except Exception:
        pass
    try:
        if f.name:
            out['font'] = f.name
    except Exception:
        pass
    try:
        if f.color and f.color.type is not None:
            rgb = None
            try:
                rgb = '#' + str(f.color.rgb) if f.color.rgb is not None else None
            except Exception:
                rgb = None
            if rgb:
                out['color'] = rgb
            else:
                try:
                    if f.color.theme_color is not None:
                        out['color'] = 'theme:' + str(f.color.theme_color)
                except Exception:
                    pass
    except Exception:
        pass
    return out


def parse_deck(name, path):
    prs = Presentation(path)
    deck = {
        'name': name,
        'file': path,
        'slide_width_in': round(prs.slide_width / 914400, 3),
        'slide_height_in': round(prs.slide_height / 914400, 3),
        'slides': [],
    }
    fonts = Counter()
    sizes = Counter()
    colors = Counter()
    for idx, slide in enumerate(prs.slides, start=1):
        s = {
            'index': idx,
            'layout': slide.slide_layout.name,
            'shapes': [],
            'texts': [],
            'images': 0,
            'tables': 0,
            'charts': 0,
            'groups': 0,
            'notes': '',
        }
        try:
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
                s['notes'] = slide.notes_slide.notes_text_frame.text.strip()
        except Exception:
            pass
        for sh in iter_shapes(slide.shapes):
            rec = {
                'name': sh.name,
                'type': str(sh.shape_type),
                'left': round(sh.left / 914400, 2) if sh.left is not None else None,
                'top': round(sh.top / 914400, 2) if sh.top is not None else None,
                'width': round(sh.width / 914400, 2) if sh.width is not None else None,
                'height': round(sh.height / 914400, 2) if sh.height is not None else None,
            }
            if sh.shape_type == 6:
                s['groups'] += 1
            if sh.shape_type == 13:
                s['images'] += 1
            if getattr(sh, 'has_table', False):
                s['tables'] += 1
                rows, cols = len(sh.table.rows), len(sh.table.columns)
                rec['table'] = {'rows': rows, 'cols': cols,
                                'cells': [[c.text.replace('\n', ' / ')[:120] for c in r.cells] for r in sh.table.rows]}
            if getattr(sh, 'has_chart', False):
                s['charts'] += 1
                try:
                    rec['chart'] = {'type': str(sh.chart.chart_type), 'series': len(sh.chart.series)}
                except Exception:
                    rec['chart'] = {}
            try:
                rec['fill'] = color_name(sh.fill)
            except Exception:
                rec['fill'] = None
            try:
                rec['line'] = color_name(sh.line.fill) if sh.line else None
            except Exception:
                rec['line'] = None
            if getattr(sh, 'has_text_frame', False):
                paras = []
                for p in sh.text_frame.paragraphs:
                    ptxt = ''.join(r.text for r in p.runs)
                    if ptxt.strip():
                        pinfo = {'text': ptxt, 'level': p.level, 'runs': []}
                        for r in p.runs:
                            fi = font_info(r)
                            if fi:
                                pinfo['runs'].append(fi)
                            if fi.get('font'):
                                fonts[fi['font']] += len(r.text)
                            if fi.get('size'):
                                sizes[fi['size']] += len(r.text)
                            if fi.get('color'):
                                colors[fi['color']] += len(r.text)
                        paras.append(pinfo)
                if paras:
                    rec['paragraphs'] = paras
                    s['texts'].append('\n'.join(p['text'] for p in paras))
            s['shapes'].append(rec)
        deck['slides'].append(s)
    deck['font_usage_chars'] = dict(fonts.most_common())
    deck['font_size_usage_chars'] = dict(sizes.most_common())
    deck['text_color_usage_chars'] = dict(colors.most_common())
    return deck


summary = {}
for name, path in DECKS.items():
    d = parse_deck(name, path)
    with open(os.path.join(OUT, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    summary[name] = {
        'slides': len(d['slides']),
        'canvas_in': [d['slide_width_in'], d['slide_height_in']],
        'fonts': d['font_usage_chars'],
        'sizes': d['font_size_usage_chars'],
        'text_colors': d['text_color_usage_chars'],
        'images_per_slide': [s['images'] for s in d['slides']],
        'tables_per_slide': [s['tables'] for s in d['slides']],
        'charts_per_slide': [s['charts'] for s in d['slides']],
        'shapes_per_slide': [len(s['shapes']) for s in d['slides']],
        'notes_present': [i + 1 for i, s in enumerate(d['slides']) if s['notes']],
    }
with open(os.path.join(OUT, 'summary.json'), 'w', encoding='utf-8') as f:
    json.dump(summary, f, ensure_ascii=False, indent=1)
print(json.dumps(summary, ensure_ascii=False, indent=1))
