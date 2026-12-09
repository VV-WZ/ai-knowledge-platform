import json, os
OUT = r'd:\快速入门\docs\reference-analysis\_data'
for name in ['MCOP', 'MSRS-SLAM', 'Swarm-Tracker']:
    d = json.load(open(os.path.join(OUT, name + '.json'), encoding='utf-8'))
    lines = ['# ' + name + f" ({len(d['slides'])} slides, {d['slide_width_in']}x{d['slide_height_in']} in)", '']
    for s in d['slides']:
        texts = s['texts']
        head = texts[:4]
        lines.append(f"## P{s['index']:02d}  shapes={len(s['shapes'])} img={s['images']} tbl={s['tables']}")
        for t in head:
            one = ' '.join(t.split())
            lines.append('  - ' + one[:220])
        lines.append('')
    open(os.path.join(OUT, name + '_outline.md'), 'w', encoding='utf-8').write('\n'.join(lines))
    print('wrote', name, len(lines))
