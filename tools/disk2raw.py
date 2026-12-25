# Unpack a RuneScape disk store (main_file_cache.dat2 + idx) into raw/idx/group/file.bin
# usage: python3 -I disk2raw.py <cachedir> <outdir>
import sys, os, struct, bz2, zlib, lzma
cache, out = sys.argv[1], sys.argv[2]
dat = open(os.path.join(cache, 'main_file_cache.dat2'), 'rb')

def read_group(idx, gid):
    with open(os.path.join(cache, 'main_file_cache.idx%d' % idx), 'rb') as f:
        f.seek(gid * 6); e = f.read(6)
    if len(e) < 6: return None
    size = int.from_bytes(e[:3], 'big'); sector = int.from_bytes(e[3:], 'big')
    if not size or not sector: return None
    buf = bytearray(); part = 0
    hl = 10 if gid > 0xFFFF else 8
    while len(buf) < size:
        dat.seek(sector * 520); s = dat.read(520)
        if hl == 10: g, p = struct.unpack('>IH', s[:6]); nxt = int.from_bytes(s[6:9], 'big'); i = s[9]
        else: g, p = struct.unpack('>HH', s[:4]); nxt = int.from_bytes(s[4:7], 'big'); i = s[7]
        if g != gid or p != part or i != idx: raise ValueError('bad sector %d/%d' % (idx, gid))
        buf += s[hl:hl + min(520 - hl, size - len(buf))]; sector = nxt; part += 1
    return bytes(buf)

def decompress(b):
    t = b[0]; clen = struct.unpack('>I', b[1:5])[0]
    if t == 0: return b[5:5 + clen]
    dlen = struct.unpack('>I', b[5:9])[0]; data = b[9:9 + clen]
    if t == 1: r = bz2.decompress(b'BZh1' + data)
    elif t == 2: r = zlib.decompress(data, 31)
    elif t == 3:
        prop = data[0]; dsize = struct.unpack('<I', data[1:5])[0]
        lc = prop % 9; rest = prop // 9
        d = lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=[{'id': lzma.FILTER_LZMA1, 'lc': lc, 'lp': rest % 5, 'pb': rest // 5, 'dict_size': max(dsize, 4096)}])
        r = d.decompress(data[5:], dlen)
    else: raise ValueError('compression %d' % t)
    assert len(r) == dlen, (len(r), dlen)
    return r

def table(idx):
    d = decompress(read_group(255, idx)); p = 0
    def u(n):
        nonlocal p
        v = int.from_bytes(d[p:p + n], 'big'); p += n; return v
    fmt = u(1)
    if fmt >= 6: u(4)
    flags = u(1)
    def num():
        if fmt < 7: return u(2)
        return u(4) & 0x7FFFFFFF if d[p] & 0x80 else u(2)
    n = num(); ids = []; a = 0
    for _ in range(n): a += num(); ids.append(a)
    if flags & 1: p += 4 * n
    p += 4 * n                      # crc
    if flags & 8: p += 4 * n        # uncompressed hash
    if flags & 2: p += 64 * n       # whirlpool
    if flags & 4: p += 8 * n        # sizes
    p += 4 * n                      # version
    counts = [num() for _ in range(n)]
    files = {}
    for g, c in zip(ids, counts):
        a = 0; l = []
        for _ in range(c): a += num(); l.append(a)
        files[g] = l
    return fmt, flags, files

def split(data, n):
    if n == 1: return [data]
    chunks = data[-1]; p = len(data) - 1 - chunks * n * 4
    rows = []
    for c in range(chunks):
        cs = 0; row = []
        for f in range(n):
            cs += struct.unpack('>i', data[p:p + 4])[0]; p += 4; row.append(cs)
        rows.append(row)
    files = [bytearray() for _ in range(n)]; q = 0
    for row in rows:
        for f in range(n): files[f] += data[q:q + row[f]]; q += row[f]
    return files

for idx in (0, 1, 2, 7, 16, 18, 20, 21, 26):
    fmt, flags, files = table(idx)
    groups = [32] if idx == 2 else list(files)
    ok = bad = nf = 0
    for g in groups:
        try:
            raw = read_group(idx, g)
            parts = split(decompress(raw), len(files[g]))
        except Exception as e:
            bad += 1
            continue
        d = os.path.join(out, str(idx), str(g)); os.makedirs(d, exist_ok=True)
        for fid, part in zip(files[g], parts):
            open(os.path.join(d, '%d.bin' % fid), 'wb').write(part); nf += 1
        ok += 1
    print('idx', idx, 'fmt', fmt, 'flags', flags, 'groups', ok, 'bad', bad, 'files', nf)
