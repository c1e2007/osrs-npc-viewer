"""Builds the two small index files the RuneScape (Dec 2026) pages need: NPC names and the object field table.

python -I tools/rs3_build.py <folder holding rs3.py and map_locs.jsonc>
"""
import json, os, re, sys
from concurrent.futures import ThreadPoolExecutor

SRC = os.path.abspath(sys.argv[1])
sys.path.insert(0, SRC)
import rs3, rs3map

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'rs3')
USED = {'models', 'name', 'width', 'length', 'mirror', 'color_replacements', 'material_replacements', 'scaleX', 'scaleY',
        'scaleZ', 'translateX', 'translateY', 'translateZ', 'morphs_1', 'morphs_2', 'morphs_1_v2', 'morphs_2_v2'}


def dump(name, value):
    with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f:
        json.dump(value, f, separators=(',', ':'), ensure_ascii=False)


# object opcodes: [field name or 0, payload shape]
dump('locs.json', {op: [v['name'] if v['name'] in USED else 0, v['read']] for op, v in rs3map.loc_table().items()})

with ThreadPoolExecutor(8) as pool:
    groups = list(pool.map(lambda g: (g, rs3.files(rs3.OBJ_NPCS, g)), sorted(rs3.table(rs3.OBJ_NPCS))))
rows, failed = [], 0
for group, parts in groups:
    for f, data in parts.items():
        ident = group << rs3.BITS[rs3.OBJ_NPCS] | f
        try:
            d = rs3.parse(data, rs3.OBJ_NPCS)
        except Exception:
            failed += 1
            continue
        name, models = d.get(2), d.get(1)
        if name and name != 'null' and models:
            rows.append([ident, name, d.get(0x5F) or 0, models, d.get(0x28) or []])
dump('npcs.json', sorted(rows))
print(len(rows), 'npcs,', failed, 'unreadable')
