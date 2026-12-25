# Decode abextm flatcache files into raw per-file binaries.
# usage: python3 -I flat2raw.py <cachedir> <outdir> idx[,idx...]
import sys, os, base64, bz2, zlib, gzip, struct
cache, out, idxs = sys.argv[1], sys.argv[2], [int(x) for x in sys.argv[3].split(',')]

def decompress(b):
    t = b[0]; clen = struct.unpack('>I', b[1:5])[0]
    if t == 0: return b[5:5+clen]
    dlen = struct.unpack('>I', b[5:9])[0]
    data = b[9:9+clen]
    if t == 1: return bz2.decompress(b'BZh1' + data)
    if t == 2: return gzip.decompress(data)
    raise Exception('compression %d' % t)

def split(data, nfiles):
    if nfiles == 1: return [data]
    chunks = data[-1]
    pos = len(data) - 1 - chunks * nfiles * 4
    sizes = [0]*nfiles; chunkSizes = []
    p = pos
    for c in range(chunks):
        cs = 0; row = []
        for f in range(nfiles):
            cs += struct.unpack('>i', data[p:p+4])[0]; p += 4
            row.append(cs); sizes[f] += cs
        chunkSizes.append(row)
    files = [bytearray() for _ in range(nfiles)]
    q = 0
    for c in range(chunks):
        for f in range(nfiles):
            n = chunkSizes[c][f]; files[f] += data[q:q+n]; q += n
    return [bytes(x) for x in files]

for idx in idxs:
    arch = None; fileids = []; contents = None
    def flush():
        if arch is None or contents is None: return
        try:
            data = decompress(contents)
        except Exception as e:
            print('skip', idx, arch, e); return
        parts = split(data, len(fileids)) if fileids else [data]
        d = os.path.join(out, str(idx), str(arch)); os.makedirs(d, exist_ok=True)
        for fid, part in zip(fileids or [0], parts):
            open(os.path.join(d, '%d.bin' % fid), 'wb').write(part)
    for line in open(os.path.join(cache, '%d.flatcache' % idx)):
        line = line.rstrip('\n')
        if line.startswith('id='):
            flush(); arch = int(line[3:]); fileids = []; contents = None
        elif line.startswith('contents='):
            contents = base64.b64decode(line[9:])
        elif line.startswith('file='):
            fileids.append(int(line.split('=')[1]))
    flush()
    print('done', idx)
