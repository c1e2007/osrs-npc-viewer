# Reads a JS5 disk store (main_file_cache.dat2 + idx files) and writes
# raw/<index>/<group>/<file>.bin for the chosen indexes.
# usage: python3 -I disk2raw.py <cachedir> <outdir> idx[,idx...]
import sys, os, struct, bz2, gzip, lzma
cache, out, idxs = sys.argv[1], sys.argv[2], [int(x) for x in sys.argv[3].split(',')]
dat = open(os.path.join(cache, 'main_file_cache.dat2'), 'rb')

def read_group(idx, group):
    f = open(os.path.join(cache, 'main_file_cache.idx%d' % idx), 'rb')
    f.seek(group * 6); e = f.read(6)
    if len(e) < 6: return None
    size = (e[0] << 16) | (e[1] << 8) | e[2]
    sector = (e[3] << 16) | (e[4] << 8) | e[5]
    if size == 0 or sector == 0: return None
    big = group > 0xFFFF
    hdr = 10 if big else 8
    data = bytearray(); chunk = 0
    while len(data) < size:
        if sector == 0: return None
        dat.seek(sector * 520); s = dat.read(520)
        if big: g, c, nxt, i = struct.unpack('>IHIB', s[:4] + s[4:6] + b'\0' + s[6:9] + s[9:10])
        else: g, c, nxt, i = struct.unpack('>HHIB', s[:2] + s[2:4] + b'\0' + s[4:7] + s[7:8])
        if g != group or c != chunk or i != idx: return None
        n = min(520 - hdr, size - len(data))
        data += s[hdr:hdr + n]; sector = nxt; chunk += 1
    return bytes(data)

def decompress(b):
    t = b[0]; clen = struct.unpack('>I', b[1:5])[0]
    if t == 0: return b[5:5 + clen]
    dlen = struct.unpack('>I', b[5:9])[0]; data = b[9:9 + clen]
    if t == 1: return bz2.decompress(b'BZh1' + data)
    if t == 2: return gzip.decompress(data)
    if t == 3:
        props = data[:5]
        hdr = props + struct.pack('<Q', dlen)
        return lzma.decompress(hdr + data[5:], format=lzma.FORMAT_ALONE)
    raise Exception('compression %d' % t)

def smart32(b, p):
    if b[p] & 0x80: return struct.unpack('>I', b[p:p+4])[0] & 0x7FFFFFFF, p + 4
    return struct.unpack('>H', b[p:p+2])[0], p + 2

def ref_table(idx):
    raw = read_group(255, idx)
    if raw is None: return None
    b = decompress(raw); p = 0
    proto = b[p]; p += 1
    if proto >= 6: p += 4
    flags = b[p]; p += 1
    def cnt():
        nonlocal p
        if proto >= 7: v, p = smart32(b, p); return v
        v = struct.unpack('>H', b[p:p+2])[0]; p += 2; return v
    n = cnt(); groups = []; acc = 0
    for _ in range(n): acc += cnt(); groups.append(acc)
    if flags & 1: p += 4 * n
    p += 4 * n  # crc
    if flags & 4: p += 4 * n   # uncompressed crc? (rs3 'hash')
    if flags & 2: p += 64 * n  # whirlpool
    if flags & 8: p += 8 * n   # sizes
    p += 4 * n  # versions
    fcounts = [cnt() for _ in range(n)]
    files = []
    for g in range(n):
        acc = 0; l = []
        for _ in range(fcounts[g]): acc += cnt(); l.append(acc)
        files.append(l)
    return dict(zip(groups, files))

def split(data, fileids):
    n = len(fileids)
    if n == 1: return [data]
    chunks = data[-1]; p = len(data) - 1 - chunks * n * 4
    rows = []
    for c in range(chunks):
        cs = 0; row = []
        for f in range(n):
            cs += struct.unpack('>i', data[p:p+4])[0]; p += 4; row.append(cs)
        rows.append(row)
    out = [bytearray() for _ in range(n)]; q = 0
    for c in range(chunks):
        for f in range(n):
            k = rows[c][f]; out[f] += data[q:q+k]; q += k
    return [bytes(x) for x in out]

for idx in idxs:
    table = ref_table(idx)
    ok = bad = 0
    for g, files in table.items():
        raw = read_group(idx, g)
        if raw is None: bad += 1; continue
        try: data = decompress(raw)
        except Exception as e: bad += 1; continue
        try: parts = split(data, files)
        except Exception: bad += 1; continue
        d = os.path.join(out, str(idx), str(g)); os.makedirs(d, exist_ok=True)
        for fid, part in zip(files, parts):
            open(os.path.join(d, '%d.bin' % fid), 'wb').write(part)
        ok += 1
    print('index', idx, 'groups ok', ok, 'missing/bad', bad, flush=True)
