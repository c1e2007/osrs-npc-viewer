# Decodes NPC, object, animation and render-animation configs from an RS2 (2012-era)
# cache unpacked by disk2raw.py, and writes defs.txt for the Java extractor.
import sys, os, struct, collections
raw, outp = sys.argv[1], sys.argv[2]
NEW = len(sys.argv) > 3 and sys.argv[3] == 'new'  # 2013+: u16 counts in bases and frames

class Buf:
    def __init__(s, b): s.b = b; s.p = 0
    def u8(s): v = s.b[s.p]; s.p += 1; return v
    def i8(s): v = s.u8(); return v - 256 if v > 127 else v
    def u16(s): v = (s.b[s.p] << 8) | s.b[s.p+1]; s.p += 2; return v
    def i16(s): v = s.u16(); return v - 65536 if v > 32767 else v
    def u24(s): v = (s.b[s.p] << 16) | (s.b[s.p+1] << 8) | s.b[s.p+2]; s.p += 3; return v
    def i32(s): v = struct.unpack('>i', s.b[s.p:s.p+4])[0]; s.p += 4; return v
    def str(s):
        e = s.b.index(0, s.p); v = s.b[s.p:e].decode('latin-1'); s.p = e + 1; return v
    def bigsmart(s):
        if s.b[s.p] & 0x80: return s.i32() & 0x7FFFFFFF
        v = s.u16(); return -1 if v == 32767 else v
    def smart(s):
        if s.b[s.p] < 128: return s.u8()
        return s.u16() - 32768
    def params(s):
        for _ in range(s.u8()):
            st = s.u8() == 1; s.u24()
            s.str() if st else s.i32()

def files(idx):
    d = os.path.join(raw, str(idx))
    for g in sorted(os.listdir(d), key=int):
        for f in sorted(os.listdir(os.path.join(d, g)), key=lambda x: int(x[:-4])):
            yield int(g), int(f[:-4]), open(os.path.join(d, g, f), 'rb').read()

unknown = collections.Counter()

def npc(b):
    d = dict(name='null', models=[], size=1, recolor=[], retex=[], combat=-1, ws=128, hs=128, bas=-1)
    s = Buf(b)
    while True:
        op = s.u8()
        if op == 0: break
        if op == 1: d['models'] = [s.bigsmart() for _ in range(s.u8())]
        elif op == 2: d['name'] = s.str()
        elif op == 12: d['size'] = s.u8()
        elif 30 <= op < 35 or 150 <= op < 155: s.str()
        elif op == 40:
            for _ in range(s.u8()): d['recolor'] += [s.u16(), s.u16()]
        elif op == 41:
            for _ in range(s.u8()): d['retex'] += [s.u16(), s.u16()]
        elif op == 42: s.p += s.u8()
        elif op in (44, 45): s.u16()
        elif op == 60: [s.bigsmart() for _ in range(s.u8())]
        elif op in (93, 99, 107, 109, 111, 141, 143, 158, 159, 162): pass
        elif op == 95: d['combat'] = s.u16()
        elif op == 97: d['ws'] = s.u16()
        elif op == 98: d['hs'] = s.u16()
        elif op in (100, 101): s.i8()
        elif op in (102, 103, 123, 137, 142): s.u16()
        elif op in (106, 118):
            s.u16(); s.u16()
            if op == 118: s.u16()
            for _ in range(s.u8() + 1): s.u16()
        elif op == 113: s.u16(); s.u16()
        elif op == 114: s.i8(); s.i8()
        elif op == 115: s.u8(); s.u8()
        elif op in (119, 125): s.i8()
        elif op == 121:
            for _ in range(s.u8()): s.u8(); s.i8(); s.i8(); s.i8()
        elif op in (122, 138, 139): s.bigsmart()
        elif op == 127: d['bas'] = s.u16()
        elif op in (128, 140, 163, 165, 168): s.u8()
        elif op == 134: s.u16(); s.u16(); s.u16(); s.u16(); s.u8()
        elif op in (135, 136): s.u8(); s.u16()
        elif op == 155: s.p += 4
        elif op == 160: [s.u16() for _ in range(s.u8())]
        elif op == 164: s.u16(); s.u16()
        elif 170 <= op < 176: s.u16()
        elif op == 249: s.params()
        else:
            unknown['npc %d' % op] += 1; d['partial'] = True; break
    return d

def bas(b):
    s = Buf(b); anims = []
    stand = walk = -1
    while s.p < len(b):
        op = s.u8()
        if op == 0: break
        if op == 1:
            stand, walk = s.u16(), s.u16()
        elif 2 <= op <= 9 or op in (30, 32, 35) or 38 <= op <= 51:
            anims.append(s.u16())
        elif op == 26: s.u8(); s.u8()
        elif op == 27: s.u8(); [s.i16() for _ in range(6)]
        elif op == 28: s.p += 12
        elif op in (29, 31, 34, 37): s.u8()
        elif op in (33, 36): s.i16()
        elif op == 52:
            for _ in range(s.u8()): s.u16(); s.u8()
        elif op == 53: pass
        elif op == 54: s.u8(); s.u8()
        elif op == 55: s.u8(); s.u16()
        elif op == 56: s.u8(); s.i16(); s.i16(); s.i16()
        else: unknown['bas %d' % op] += 1; break
    own = [a for a in [stand, walk] + anims if 0 <= a < 65535]
    return own

def seq(b):
    s = Buf(b); frames = None
    while s.p < len(b):
        op = s.u8()
        if op == 0: break
        if op == 1:
            n = s.u16()
            lens = [s.u16() for _ in range(n)]
            lo = [s.u16() for _ in range(n)]
            hi = [s.u16() for _ in range(n)]
            frames = ([(h << 16) | l for h, l in zip(hi, lo)], lens)
        elif op in (2, 6, 7): s.u16()
        elif op == 3:
            for _ in range(s.u8()): s.u8()
        elif op in (4, 14, 15, 16, 18): pass
        elif op in (5, 8, 9, 10, 11, 17): s.u8()
        elif op == 12:
            n = s.u8(); [s.u16() for _ in range(2 * n)]
        elif op == 13:
            for _ in range(s.u16()):
                k = s.u8()
                if k > 0:
                    s.u24(); [s.u16() for _ in range(k - 1)]
        elif op == 19: s.u8(); s.u8()
        elif op == 20: s.u8(); s.u16(); s.u16()
        elif op == 22: s.i32()
        elif op == 24: s.u16()
        elif op == 249: s.params()
        else:
            unknown['seq %d' % op] += 1; break
    return frames

def loc(b):
    d = dict(name='null', models=None, types=None, recolor=[], retex=[], sx=128, sy=128, sz=128, anim=-1, w=1, l=1)
    s = Buf(b)
    def model_groups():
        types = []; models = []
        for _ in range(s.u8()):
            types.append(s.i8())
            models.append([s.bigsmart() for _ in range(s.u8())])
        return types, models
    while True:
        op = s.u8()
        if op == 0: break
        if op in (1, 5):
            d['types'], d['models'] = model_groups()
            if op == 5:
                model_groups()  # low detail set, ignored
        elif op == 2: d['name'] = s.str()
        elif op == 14: d['w'] = s.u8()
        elif op == 15: d['l'] = s.u8()
        elif op in (17, 18, 21, 22, 23, 27, 62, 64, 73, 74, 82, 88, 89, 90, 91, 94, 96, 97, 98, 103, 105, 168, 169, 177, 189): pass
        elif op in (19, 28, 69, 75, 81, 101, 104, 178): s.u8()
        elif op in (29, 39): s.i8()
        elif op == 24:
            a = s.bigsmart()
            if a != -1: d['anim'] = a
        elif 30 <= op < 35 or 150 <= op < 155: s.str()
        elif op == 40:
            for _ in range(s.u8()): d['recolor'] += [s.u16(), s.u16()]
        elif op == 41:
            for _ in range(s.u8()): d['retex'] += [s.u16(), s.u16()]
        elif op == 42: s.p += s.u8()
        elif op in (44, 45): s.u16()
        elif op == 65: d['sx'] = s.u16()
        elif op == 66: d['sy'] = s.u16()
        elif op == 67: d['sz'] = s.u16()
        elif op in (70, 71, 72, 95, 164, 165, 166): s.i16()
        elif op in (77, 92):
            s.u16(); s.u16()
            if op == 92: s.bigsmart()
            for _ in range(s.u8() + 1): s.bigsmart()
        elif op == 78: s.u16(); s.u8()
        elif op == 79:
            s.u16(); s.u16(); s.u8()
            for _ in range(s.u8()): s.u16()
        elif op in (93, 102, 107, 167) or 190 <= op < 196: s.u16()
        elif op in (99, 100): s.u8(); s.u16()
        elif op == 106:
            for _ in range(s.u8()):
                a = s.bigsmart(); s.u8()
                if d['anim'] < 0: d['anim'] = a
        elif op == 160: [s.u16() for _ in range(s.u8())]
        elif op == 162: s.i32()
        elif op == 163: s.p += 4
        elif op in (170, 171): s.smart()
        elif op in (196, 197): s.u8()
        elif op == 198: pass
        elif op == 173: s.u16(); s.u16()
        elif op == 249: s.params()
        else:
            unknown['loc %d' % op] += 1; d['partial'] = True; break
    return d

# ---- run
import json, gzip
seqs = {}
for g, f, b in files(20):
    try: r = seq(b)
    except IndexError: unknown['seq parse error'] += 1; continue
    if r: seqs[(g << 7) | f] = r
bass = {f: bas(b) for g, f, b in files(2) if g == 32}
npcs = []
for g, f, b in files(18):
    d = npc(b); d['id'] = (g << 7) | f; npcs.append(d)
locs = []
for g, f, b in files(16):
    d = loc(b); d['id'] = (g << 8) | f; locs.append(d)
out = outp
os.makedirs(out, exist_ok=True)

# bases (framemaps): u8 n, types[n], flags[n], parts u16[n], counts[n], labels
bases = {}
for g, f, b in files(1):
    if NEW: n = (b[0] << 8) | b[1]; p = 2
    else: n = b[0]; p = 1
    types = list(b[p:p+n]); p += n
    p += n + 2 * n
    if NEW:
        # 2013+: label counts and labels are unsigned smarts
        r = Buf(b); r.p = p
        def usmart():
            if r.b[r.p] < 128: return r.u8()
            return r.u16() - 32768
        counts = [usmart() for _ in range(n)]
        labels = [[usmart() for _ in range(c)] for c in counts]
    else:
        counts = list(b[p:p+n]); p += n
        labels = []
        for c in counts: labels.append(list(b[p:p+c])); p += c
    bases[g] = (types, labels)
os.makedirs(os.path.join(out, 'fm'), exist_ok=True)
for bid, (types, labels) in bases.items():
    json.dump({'t': types, 'm': labels, 'r4096': 1}, open(os.path.join(out, 'fm', '%d.json' % bid), 'w'), separators=(',', ':'))

# frames: u8 1, u16 base, u8 n, flags[n], signed smarts
frame_base = {}
os.makedirs(os.path.join(out, 'fr'), exist_ok=True)
cur = None; body = []; count = 0
def flush_frames(g):
    global body, count
    if count:
        data = struct.pack('>H', count | (0x8000 if NEW else 0)) + b''.join(body)
        with gzip.open(os.path.join(out, 'fr', '%d.bin' % g), 'wb', compresslevel=9) as fh: fh.write(data)
    body = []; count = 0
for g, f, b in files(0):
    if cur is not None and g != cur: flush_frames(cur)
    cur = g
    if len(b) < 5: continue
    if b[0] >= 2: bid = (b[1] << 8) | b[2]; n = (b[3] << 8) | b[4]; fo = 5
    else: bid = (b[1] << 8) | b[2]; n = b[3]; fo = 4
    if bid not in bases: continue
    types = bases[bid][0]
    s = Buf(b); s.p = fo + n
    idx = []; xs = []; ys = []; zs = []
    last = -1
    try:
        for i in range(min(n, len(types))):
            fl = b[fo + i]
            if fl == 0: continue
            if types[i] != 0:
                for j in range(i - 1, last, -1):
                    if types[j] == 0:
                        idx.append(j); xs.append(0); ys.append(0); zs.append(0); break
            d = 128 if types[i] == 3 else 0
            x = s.smart() - 64 if False else None
            def ss():
                if s.b[s.p] < 128: v = s.b[s.p] - 64; s.p += 1
                else: v = ((s.b[s.p] << 8) | s.b[s.p+1]) - 49152; s.p += 2
                return v
            x = ss() if fl & 1 else d
            y = ss() if fl & 2 else d
            z = ss() if fl & 4 else d
            idx.append(i); xs.append(x); ys.append(y); zs.append(z); last = i
    except IndexError:
        continue
    frame_base[(g << 16) | f] = bid
    rec = struct.pack('>HHH', f, bid, len(idx))
    for k in range(len(idx)):
        rec += struct.pack('>Hhhh' if NEW else '>Bhhh', idx[k], max(-32768, min(32767, xs[k])), max(-32768, min(32767, ys[k])), max(-32768, min(32767, zs[k])))
    body.append(rec); count += 1
if cur is not None: flush_frames(cur)

seq_fm = {}
by_fm = collections.defaultdict(dict)
for sid, (frames, lens) in seqs.items():
    if not frames: continue
    fm = frame_base.get(frames[0])
    if fm is None: continue
    seq_fm[sid] = fm
    by_fm[fm][sid] = [frames, lens, -1]
os.makedirs(os.path.join(out, 'anims'), exist_ok=True)
for fm, d in by_fm.items():
    json.dump(d, open(os.path.join(out, 'anims', '%d.json' % fm), 'w'), separators=(',', ':'))

def clean(n):
    import re
    return re.sub(r'<[^>]*>', '', n).strip()

items = open(os.path.join(out, 'items.txt'), 'w')
nrows = []
for n in npcs:
    name = clean(n['name'])
    models = [m for m in n['models'] if m >= 0]
    if not name or name.lower() == 'null' or not models: continue
    own = bass.get(n['bas'], [])
    own = [a for a in own if a in seqs]
    own = list(dict.fromkeys(own))
    fm = next((seq_fm[a] for a in own if a in seq_fm), -1)
    own = [a for a in own if seq_fm.get(a) == fm]
    labels = ['Standing', 'Walking'][:len(own)] + ['Animation'] * max(0, len(own) - 2)
    nrows.append([n['id'], name, n['combat'], n['size'], models, n['recolor'], n['retex'], n['ws'], n['hs'], own, fm, 0, 0, labels])
    items.write('npc|%s|%s|%s|%d|%d|%d\n' % (','.join(map(str, models)), ','.join(map(str, n['recolor'])), ','.join(map(str, n['retex'])), n['ws'], n['hs'], n['ws']))
lrows = []
for l in locs:
    name = clean(l['name'])
    if not name or name.lower() == 'null' or not l['models']: continue
    gi = 0
    if l['types']:
        for k, t in enumerate(l['types']):
            if t == 10: gi = k; break
    models = [m for m in l['models'][gi] if m >= 0]
    if not models: continue
    fm = seq_fm.get(l['anim'], -1)
    lrows.append([l['id'], name, l['w'], l['l'], models, l['recolor'], l['retex'], l['sx'], l['sy'], l['sz'], l['anim'], fm, 0, 0])
    items.write('loc|%s|%s|%s|%d|%d|%d\n' % (','.join(map(str, models)), ','.join(map(str, l['recolor'])), ','.join(map(str, l['retex'])), l['sx'], l['sy'], l['sz']))
items.close()
json.dump(nrows, open(os.path.join(out, 'npcs.json'), 'w'), separators=(',', ':'))
json.dump(lrows, open(os.path.join(out, 'locs.json'), 'w'), separators=(',', ':'))
json.dump({}, open(os.path.join(out, 'textures.json'), 'w'))
print('seqs', len(seqs), 'with base', len(seq_fm), 'frames', len(frame_base), 'npcs', len(nrows), 'animated npcs', sum(1 for r in nrows if r[10] >= 0), 'locs', len(lrows))
print('unknown opcodes', unknown.most_common(10))
