# Decodes the 2013-era RuneScape model format (header bytes at the start,
# counts in a footer) and writes the viewer's compact model files (OM01).
# usage: python3 -I models2013.py <raw dir> <out dir> <items.txt>
import sys, os, struct, gzip

def footer(b):
    p = len(b)
    def u16():
        nonlocal p; p -= 2; return (b[p] << 8) | b[p + 1]
    def u8():
        nonlocal p; p -= 1; return b[p]
    f = {}
    f['colanim'] = u16(); f['unk0'] = u16(); f['uvcount'] = u16(); f['indexsize'] = u16()
    f['zsize'] = u16(); f['ysize'] = u16(); f['xsize'] = u16()
    f['hasbones'] = u8(); f['hasmaterials'] = u8(); f['flag3'] = u8(); f['hasalpha'] = u8()
    f['priority'] = u8(); f['extraflags'] = u8(); f['texmaps'] = u16(); f['faces'] = u16(); f['verts'] = u16()
    return f

class R:
    def __init__(s, b, p): s.b = b; s.p = p
    def u8(s): v = s.b[s.p]; s.p += 1; return v
    def u16(s): v = (s.b[s.p] << 8) | s.b[s.p + 1]; s.p += 2; return v
    def ss(s):
        v = s.b[s.p]
        if v < 128: s.p += 1; return v - 64
        v = ((s.b[s.p] << 8) | s.b[s.p + 1]) - 49152; s.p += 2; return v

NONE = None  # replaced per model when encoding

def read_labels(b, p, n, size, plus_one):
    # one label per vertex: plain bytes when the buffer is one byte per vertex,
    # otherwise unsigned smarts (1 byte below 128, else 2 bytes)
    if not plus_one: return list(b[p:p + n])
    # With extra flag 16, labels are stored plus one, so 0 means "no label".
    if size == n: return [v - 1 if v else NONE for v in b[p:p + n]]
    r = R(b, p); out = []
    for _ in range(n):
        v = b[r.p]
        if v < 128: r.p += 1
        else: v = r.u16() - 32768
        out.append(v - 1 if v else NONE)
    return out

def decode(b):
    f = footer(b)
    vc, fc, tc = f['verts'], f['faces'], f['texmaps']
    p = 3  # header1, header2, model version
    texflags = b[p:p + tc]; p += tc
    vflags = p; p += vc
    rtype = None
    if f['extraflags'] & 1: rtype = p; p += fc
    tritype = p; p += fc
    prio = None
    if f['priority'] == 255: prio = p; p += fc
    if f['flag3']: p += f['colanim']
    bones = None
    if f['hasbones']: bones = p; p += f['unk0']
    alpha = None
    if f['hasalpha']: alpha = p; p += fc
    index = p; p += f['indexsize']
    mats = None
    if f['hasmaterials']: mats = p; p += 2 * fc
    p += f['uvcount']
    colors = p; p += 2 * fc
    xs = p; p += f['xsize']; ys = p; p += f['ysize']; zs = p; p += f['zsize']
    # vertices
    rf, rx, ry, rz = R(b, vflags), R(b, xs), R(b, ys), R(b, zs)
    X = [0] * vc; Y = [0] * vc; Z = [0] * vc
    x = y = z = 0
    for i in range(vc):
        fl = rf.u8()
        if fl & 1: x += rx.ss()
        if fl & 2: y += ry.ss()
        if fl & 4: z += rz.ss()
        X[i] = x; Y[i] = y; Z[i] = z
    if rx.p != ys or ry.p != zs or rz.p != zs + f['zsize']:
        raise ValueError('vertex data size')
    # faces
    rt, ri = R(b, tritype), R(b, index)
    A = [0] * fc; B = [0] * fc; C = [0] * fc
    a = bb = c = last = 0
    for i in range(fc):
        t = rt.u8() & 7
        if t == 1:
            a = ri.ss() + last; bb = ri.ss() + a; c = ri.ss() + bb; last = c
        elif t == 2:
            bb = c; c = ri.ss() + last; last = c
        elif t == 3:
            a = c; c = ri.ss() + last; last = c
        elif t == 4:
            a, bb = bb, a; c = ri.ss() + last; last = c
        A[i] = a; B[i] = bb; C[i] = c
    if ri.p != index + f['indexsize']: raise ValueError('index size')
    for i in range(fc):
        if not (0 <= A[i] < vc and 0 <= B[i] < vc and 0 <= C[i] < vc): raise ValueError('index range')
    col = [(b[colors + 2 * i] << 8) | b[colors + 2 * i + 1] for i in range(fc)]
    tex = [((b[mats + 2 * i] << 8) | b[mats + 2 * i + 1]) - 1 for i in range(fc)] if mats is not None else None
    return dict(vc=vc, fc=fc, X=X, Y=Y, Z=Z, A=A, B=B, C=C, col=col,
                alpha=b[alpha:alpha + fc] if alpha is not None else None,
                tex=tex, rtype=b[rtype:rtype + fc] if rtype is not None else None,
                bones=read_labels(b, bones, vc, f['unk0'], bool(f['extraflags'] & 16)) if bones is not None else None,
                prio=f['priority'] if f['priority'] != 255 else 0)

def encode(m):
    vc, fc = m['vc'], m['fc']
    big = any(abs(v) > 32000 for arr in (m['X'], m['Y'], m['Z']) for v in arr)
    if m['bones']:
        real = [v for v in m['bones'] if v is not None]
        wide = bool(real) and max(real) > 254
        none = 65535 if wide else 255
        m['bones'] = [none if v is None else v for v in m['bones']]
    else:
        wide = False
    flags = (1 if m['alpha'] else 0) | (2 if m['tex'] else 0) | (4 if m['rtype'] else 0) | (8 if m['bones'] else 0) | (32 if big else 0) | (128 if wide else 0)
    out = [struct.pack('>iiiBb', 0x4F4D3031, vc, fc, flags, m['prio'] if m['prio'] < 128 else 0)]
    vf = '>iii' if big else '>hhh'
    out += [struct.pack(vf, m['X'][i], m['Y'][i], m['Z'][i]) for i in range(vc)]
    ff = '>iii' if vc > 65535 else '>HHH'
    out += [struct.pack(ff, m['A'][i], m['B'][i], m['C'][i]) for i in range(fc)]
    out.append(struct.pack('>%dH' % fc, *m['col']))
    if m['alpha']: out.append(bytes(m['alpha']))
    if m['tex']: out.append(struct.pack('>%dh' % fc, *[t if t < 32768 else -1 for t in m['tex']]))
    if m['rtype']: out.append(bytes(m['rtype']))
    if m['bones']: out.append(struct.pack('>%dH' % vc, *m['bones']) if wide else bytes(m['bones']))
    return b''.join(out)

if __name__ == '__main__':
    raw, out, items = sys.argv[1], sys.argv[2], sys.argv[3]
    used = set()
    for line in open(items):
        for m in line.split('|')[1].split(','):
            if m: used.add(int(m))
    os.makedirs(os.path.join(out, 'm'), exist_ok=True)
    ok = bad = 0
    for mid in sorted(used):
        path = os.path.join(raw, '7', str(mid), '0.bin')
        if not os.path.exists(path): bad += 1; continue
        b = open(path, 'rb').read()
        try:
            m = decode(b)
        except Exception as e:
            bad += 1; continue
        with gzip.open(os.path.join(out, 'm', '%d.bin' % mid), 'wb', compresslevel=9) as fh:
            fh.write(encode(m))
        ok += 1
    print('models ok', ok, 'bad', bad)
