// Reads the RuneScape cache (build 952) straight from the OpenRS2 Archive, keeping what it fetched in the browser.
const SOURCE = 'https://archive.openrs2.org/caches/runescape/2802/archives';

// ---------- decompression: the archive uses gzip, bzip2 and LZMA ----------
async function gunzip(d) {
  const stream = new Blob([d]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function bunzip2(d, size) {          // a single bzip2 stream without its "BZh1" header
  const out = new Uint8Array(size);
  let at = 0, pos = 0, bits = 0, held = 0;
  const read = (n) => {
    let v = 0;
    while (n--) {
      if (!bits) { held = d[pos++]; bits = 8; }
      v = v * 2 + ((held >> --bits) & 1);
    }
    return v;
  };
  const tt = new Uint32Array(100000);
  for (;;) {
    const magic = read(24);
    read(24);
    if (magic === 0x177245) break;
    if (magic !== 0x314159) throw new Error('bad bzip2 data');
    read(32);
    read(1);
    const origin = read(24), used16 = read(16), seq = [];
    for (let i = 0; i < 16; i++) {
      if (used16 & (0x8000 >> i)) {
        const row = read(16);
        for (let j = 0; j < 16; j++) if (row & (0x8000 >> j)) seq.push(i * 16 + j);
      }
    }
    const symbols = seq.length + 2, groups = read(3), count = read(15), selectors = [], order = [0, 1, 2, 3, 4, 5];
    for (let i = 0; i < count; i++) {
      let j = 0;
      while (read(1)) j++;
      const g = order.splice(j, 1)[0];
      order.unshift(g);
      selectors.push(g);
    }
    const tables = [];
    for (let g = 0; g < groups; g++) {
      let len = read(5);
      const lens = [];
      for (let s = 0; s < symbols; s++) {
        while (read(1)) len += read(1) ? -1 : 1;
        lens.push(len);
      }
      const codes = new Map();
      let code = 0;
      for (let l = 1; l <= 20; l++) {
        for (let s = 0; s < symbols; s++) if (lens[s] === l) codes.set(l * 0x200000 + code++, s);
        code *= 2;
      }
      tables.push(codes);
    }
    const mtf = Array.from({ length: 256 }, (_, i) => i), freq = new Uint32Array(256);
    let n = 0, run = 0, weight = 1, group = 0, left = 0, table;
    for (;;) {
      if (!left) { table = tables[selectors[group++]]; left = 50; }
      left--;
      let len = 0, code = 0, sym;
      do {
        code = code * 2 + read(1);
        sym = table.get(++len * 0x200000 + code);
        if (len > 20) throw new Error('bad bzip2 code');
      } while (sym === undefined);
      if (sym < 2) { run += weight << sym; weight *= 2; continue; }
      if (run) {
        const byte = seq[mtf[0]];
        freq[byte] += run;
        while (run--) tt[n++] = byte;
        run = 0;
        weight = 1;
      }
      if (sym === symbols - 1) break;
      const v = mtf.splice(sym - 1, 1)[0];
      mtf.unshift(v);
      freq[seq[v]]++;
      tt[n++] = seq[v];
    }
    const next = new Uint32Array(256);
    for (let i = 1; i < 256; i++) next[i] = next[i - 1] + freq[i - 1];
    for (let i = 0; i < n; i++) { const b = tt[i] & 255; tt[next[b]++] |= i << 8; }
    let p = tt[origin] >>> 8, last = -1, same = 0;
    for (let i = 0; i < n; i++) {
      const e = tt[p], b = e & 255;
      p = e >>> 8;
      if (same === 4) {
        out.fill(last, at, at + b);
        at += b;
        same = 0;
        continue;
      }
      same = b === last ? same + 1 : 1;
      last = b;
      out[at++] = b;
    }
  }
  return out;
}

function unlzma(d, size) {           // raw LZMA1: properties byte, dictionary size, then the stream
  let prop = d[0];
  const lc = prop % 9;
  prop = (prop / 9) | 0;
  const lp = prop % 5, pb = (prop / 5) | 0;
  const out = new Uint8Array(size);
  let pos = 5, range = 0xffffffff, code = 0;
  for (let i = 0; i < 5; i++) code = ((code << 8) | d[pos++]) >>> 0;
  const probs = (n) => new Uint16Array(n).fill(1024);
  const normalize = () => {
    if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | d[pos++]) >>> 0; }
  };
  const bit = (p, i) => {
    const bound = (range >>> 11) * p[i];
    let r;
    if (code < bound) { range = bound; p[i] += (2048 - p[i]) >> 5; r = 0; }
    else { range -= bound; code -= bound; p[i] -= p[i] >> 5; r = 1; }
    normalize();
    return r;
  };
  const direct = (n) => {
    let r = 0;
    while (n--) {
      range >>>= 1;
      let b = 0;
      if (code >= range) { code -= range; b = 1; }
      r = r * 2 + b;
      normalize();
    }
    return r;
  };
  const tree = (p, off, n) => {
    let m = 1;
    for (let i = 0; i < n; i++) m = (m << 1) | bit(p, off + m);
    return m - (1 << n);
  };
  const reverse = (p, off, n) => {
    let m = 1, r = 0;
    for (let i = 0; i < n; i++) { const b = bit(p, off + m); m = (m << 1) | b; r |= b << i; }
    return r;
  };
  const lenCoder = () => ({ choice: probs(2), low: probs(16 << 3), mid: probs(16 << 3), high: probs(256) });
  const length = (c, ps) => {
    if (!bit(c.choice, 0)) return tree(c.low, ps << 3, 3);
    if (!bit(c.choice, 1)) return 8 + tree(c.mid, ps << 3, 3);
    return 16 + tree(c.high, 0, 8);
  };
  const lit = probs(0x300 << (lc + lp)), isMatch = probs(192), isRep = probs(12), isRep0 = probs(12), isRep1 = probs(12),
    isRep2 = probs(12), isRep0Long = probs(192), slot = probs(4 << 6), spec = probs(115), align = probs(16);
  const lens = lenCoder(), reps = lenCoder();
  let state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0, at = 0;
  while (at < size) {
    const ps = at & ((1 << pb) - 1);
    if (!bit(isMatch, (state << 4) + ps)) {
      const prev = at ? out[at - 1] : 0;
      const base = 0x300 * (((at & ((1 << lp) - 1)) << lc) + (prev >> (8 - lc)));
      let s = 1;
      if (state >= 7) {
        let match = out[at - r0 - 1];
        do {
          const mb = (match >> 7) & 1;
          match <<= 1;
          const b = bit(lit, base + ((1 + mb) << 8) + s);
          s = (s << 1) | b;
          if (mb !== b) break;
        } while (s < 0x100);
      }
      while (s < 0x100) s = (s << 1) | bit(lit, base + s);
      out[at++] = s;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    let len;
    if (bit(isRep, state)) {
      if (!bit(isRep0, state)) {
        if (!bit(isRep0Long, (state << 4) + ps)) {
          state = state < 7 ? 9 : 11;
          out[at] = out[at - r0 - 1];
          at++;
          continue;
        }
      } else {
        let dist;
        if (!bit(isRep1, state)) dist = r1;
        else {
          if (!bit(isRep2, state)) dist = r2;
          else { dist = r3; r3 = r2; }
          r2 = r1;
        }
        r1 = r0;
        r0 = dist;
      }
      len = length(reps, ps);
      state = state < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0;
      len = length(lens, ps);
      state = state < 7 ? 7 : 10;
      const s = tree(slot, Math.min(len, 3) << 6, 6);
      if (s < 4) r0 = s;
      else {
        const n = (s >> 1) - 1;
        r0 = (2 | (s & 1)) * 2 ** n;
        if (s < 14) r0 += reverse(spec, r0 - s - 1, n);
        else r0 += direct(n - 4) * 16 + reverse(align, 0, 4);
      }
      if (r0 >= 0xffffffff) break;
    }
    for (len += 2; len > 0 && at < size; len--, at++) out[at] = out[at - r0 - 1];
  }
  return out;
}

export async function unpack(d) {
  if (d[0] === 90 && d[1] === 76 && d[2] === 66) return gunzip(d.subarray(8));
  const view = new DataView(d.buffer, d.byteOffset), kind = d[0], size = view.getUint32(1);
  if (kind === 0) return d.subarray(5, 5 + size);
  const full = view.getUint32(5), body = d.subarray(9, 9 + size);
  if (kind === 1) return bunzip2(body, full);
  if (kind === 2) return gunzip(body);
  if (kind === 3) return unlzma(body, full);
  throw new Error('unknown compression ' + kind);
}

// ---------- fetching ----------
let store = null;
const waiting = [];
let busy = 0;

async function limited(job) {
  if (busy >= 6) await new Promise((go) => waiting.push(go));
  busy++;
  try {
    return await job();
  } finally {
    busy--;
    if (waiting.length) waiting.shift()();
  }
}

// the archive drops the odd request, so try a few times
async function download(url) {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      if (res.status === 404 || tries === 4) throw new Error(`${res.status} from the archive`);
    } catch (e) {
      if (tries === 4 || e.message.startsWith('404')) throw e;
    }
    await new Promise((go) => setTimeout(go, 700 * tries));
  }
}

export async function fetchGroup(archive, group) {
  const url = `${SOURCE}/${archive}/groups/${group}.dat`;
  if (store === null) store = self.caches ? await caches.open('rs952').catch(() => undefined) : undefined;
  let res = store && await store.match(url);
  if (!res) {
    res = await limited(() => download(url));
    if (store) await store.put(url, res.clone()).catch(() => {});
  }
  return unpack(new Uint8Array(await res.arrayBuffer()));
}

// ---------- reading ----------
const cp1252 = new TextDecoder('windows-1252');

export class Reader {
  constructor(d) { this.d = d; this.p = 0; this.v = new DataView(d.buffer, d.byteOffset, d.byteLength); }
  take(n) {
    if (this.p + n > this.d.length) throw new Error('ran off the end');
    this.p += n;
    return this.d.subarray(this.p - n, this.p);
  }
  u8() { if (this.p >= this.d.length) throw new Error('ran off the end'); return this.d[this.p++]; }
  u16() { this.p += 2; return this.v.getUint16(this.p - 2); }
  s16() { this.p += 2; return this.v.getInt16(this.p - 2); }
  u24() { return this.u16() * 256 + this.u8(); }
  u32() { this.p += 4; return this.v.getUint32(this.p - 4); }
  le16() { this.p += 2; return this.v.getUint16(this.p - 2, true); }
  le32() { this.p += 4; return this.v.getUint32(this.p - 4, true); }
  bigSmart() { return this.d[this.p] & 0x80 ? this.u32() & 0x7fffffff : this.u16(); }
  varushort() { const v = this.u8(); return v < 128 ? v : ((v & 127) << 8) | this.u8(); }
  string() {
    const end = this.d.indexOf(0, this.p);
    const s = cp1252.decode(this.d.subarray(this.p, end));
    this.p = end + 1;
    return s;
  }
}

const once = new Map();
export function memo(key, make) {
  if (!once.has(key)) {
    const made = make();
    once.set(key, made);
    made.catch?.(() => once.delete(key));      // a failed download may work next time
  }
  return once.get(key);
}

/** group id -> list of file ids, from an archive's reference table */
export const table = (archive) => memo('table' + archive, async () => {
  const r = new Reader(await fetchGroup(255, archive));
  const protocol = r.u8();
  if (protocol >= 6) r.u32();
  const flags = r.u8();
  const count = () => (protocol >= 7 ? r.bigSmart() : r.u16());
  const n = count(), ids = [];
  for (let i = 0, last = 0; i < n; i++) ids.push(last += count());
  if (flags & 1) r.take(4 * n);
  r.take(4 * n);
  if (flags & 8) r.take(4 * n);
  if (flags & 2) r.take(64 * n);
  if (flags & 4) r.take(8 * n);
  r.take(4 * n);
  const sizes = ids.map(count);
  return new Map(ids.map((id, i) => {
    const files = [];
    for (let k = 0, last = 0; k < sizes[i]; k++) files.push(last += count());
    return [id, files];
  }));
});

/** -> Map of file id -> bytes for one group */
export const files = (archive, group) => memo(`files${archive}_${group}`, async () => {
  const ids = (await table(archive)).get(group);
  if (!ids) return new Map();
  const data = await fetchGroup(archive, group);
  if (ids.length === 1) return new Map([[ids[0], data]]);
  const chunks = data[data.length - 1];
  const r = new Reader(data.subarray(data.length - 1 - chunks * ids.length * 4, data.length - 1));
  const sizes = ids.map(() => []);
  for (let c = 0; c < chunks; c++) {
    let size = 0;
    for (let i = 0; i < ids.length; i++) { size = (size + r.u32()) | 0; sizes[i].push(size); }
  }
  const parts = ids.map(() => []);
  for (let c = 0, p = 0; c < chunks; c++) {
    for (let i = 0; i < ids.length; i++) { parts[i].push(data.subarray(p, p + sizes[i][c])); p += sizes[i][c]; }
  }
  return new Map(ids.map((id, i) => {
    if (parts[i].length === 1) return [id, parts[i][0]];
    const all = new Uint8Array(parts[i].reduce((s, x) => s + x.length, 0));
    parts[i].reduce((p, x) => (all.set(x, p), p + x.length), 0);
    return [id, all];
  }));
});
