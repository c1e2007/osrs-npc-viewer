// Models, materials, objects and map squares of the build 952 cache.
// Layouts follow the open-source rsmv project (github.com/skillbert/rsmv).
import { Reader, fetchGroup, files, memo, table } from './cache.js';

const MAPS = 5, CONFIG = 2, OBJECTS = 16, MATERIALS = 26, MODELS = 47, TEXTURES = 53;
export const TILE = 512;

export function rgb(v) {             // packed 6/3/7 bit HSL -> [r, g, b] in 0..1
  const h = (v >> 10) / 64 + 1 / 128, s = ((v >> 7) & 7) / 8 + 1 / 16, l = (v & 127) / 128;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    t = (t + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

// ---------- object definitions ----------
const locTable = () => memo('loctable', async () => (await fetch(new URL('../../data/rs3/locs.json', import.meta.url))).json());
const FIXED = { 'unsigned byte': 1, ubyte: 1, byte: -1, bool: 1, boolean: 1, 'unsigned short': 2, ushort: 2, short: -2, utribyte: 3, uint: 4, int: -4 };

function read(r, t) {
  if (typeof t === 'number') return t;
  if (typeof t === 'string') {
    if (t in FIXED) {
      const n = Math.abs(FIXED[t]);
      let v = 0;
      for (let i = 0; i < n; i++) v = v * 256 + r.u8();
      return FIXED[t] < 0 && v >= 2 ** (8 * n - 1) ? v - 2 ** (8 * n) : v;
    }
    if (t === 'true' || t === 'false') return t === 'true';
    if (t === 'string') return r.string();
    if (t === 'variable unsigned int' || t === 'varuint' || t === 'item_modelid') return r.bigSmart();
    if (t === 'variable unsigned short' || t === 'varushort' || t === 'variable short') return r.varushort();
    if (t === 'extrasmap') {
      for (let n = r.u8(); n > 0; n--) {
        const isString = r.u8();
        r.u24();
        if (isString) r.string(); else r.u32();
      }
      return null;
    }
    throw new Error('type ' + t);
  }
  const [kind] = t;
  if (kind === 'array') {
    const [count, item] = t.length >= 3 ? [t[1], t[2]] : ['variable unsigned short', t[1]];
    const out = [];
    for (let n = read(r, count); n > 0; n--) out.push(read(r, item));
    return out;
  }
  if (kind === 'struct') return Object.fromEntries(t.slice(1).map((e) => [e[0], read(r, e[1])]));
  if (kind === 'typedtuple') return t.slice(1).map((e) => read(r, e[0]));
  if (kind === 'tuple') return t.slice(1).map((e) => read(r, e));
  if (kind === 'buffer') return r.take(typeof t[1] === 'number' ? t[1] : read(r, t[1]));
  if (kind === 'match') {
    for (const [cond, sub] of Object.entries(t[2])) {
      const m = cond.match(/^(?:>=|>)?(\d+)$/);
      if (cond === 'other' || (m && 952 >= +m[1])) return read(r, sub);
    }
  }
  throw new Error('type ' + kind);
}

const loc = (id) => memo('loc' + id, async () => {
  const spec = await locTable(), out = {};
  try {
    const data = (await files(OBJECTS, id >> 8)).get(id & 255);
    const r = new Reader(data);
    for (let op = r.u8(); op; op = r.u8()) {
      const [name, type] = spec[op];
      const value = read(r, type);
      if (name) out[name] = value;
    }
  } catch (e) {
    console.warn('object', id, e.message);
  }
  return out;
});

// ---------- floors and materials ----------
/** underlay (group 1) or overlay (group 4) */
const floor = (group, id) => memo(`floor${group}_${id}`, async () => {
  const data = (await files(CONFIG, group)).get(id);
  let colour = null, material = null, tiling = 128;
  if (data) {
    const r = new Reader(data);
    for (let op = r.u8(); op; op = r.u8()) {
      if (op === 1) colour = [...r.take(3)];
      else if (group === 1) {
        if (op === 2) material = r.u16();
        else if (op === 3) tiling = r.u16();
        else if (op !== 4 && op !== 5) break;
      } else if (op === 2) material = r.u8();
      else if (op === 3) material = r.u16();
      else if (op === 6) r.string();
      else if (op === 7 || op === 13) r.take(3);
      else if (op === 9) tiling = r.u16();
      else if (op === 11 || op === 14 || op === 16) r.u8();
      else if (op === 15) r.u16();
      else if (op !== 5 && op !== 8 && op !== 10 && op !== 12) break;
    }
  }
  if (colour && colour[0] === 255 && colour[1] === 0 && colour[2] === 255) colour = null;
  return { colour: colour && colour.map((c) => c / 255), material, tiling };
});

/** material id -> [diffuse texture id or 0, alpha: -1 solid, 0..1 cut-out below this, -2 see-through] */
export const textureOf = (material) => memo('material' + material, async () => {
  if (material === null || material < 0) return [0, -1];
  const data = (await files(MATERIALS, 0)).get(material);
  if (!data) return [0, -1];
  const r = new Reader(data);
  let tex = 0;
  try {
    if (r.u8() === 0) {
      r.take(3);
      if (r.u8() & 16) r.take(3);
      while (r.u8()) r.u16();
      const kinds = r.u8();
      if (kinds & 17) tex = r.u32();
      if (kinds & 10) r.take(4);
      r.take(4);
      if (r.u8() & 16) r.take(8);
      if (r.u8() === 255) r.take(19);
      if (kinds & 16) r.take(1);
      if (kinds & 2) r.take(4);
      if (kinds & 1 && r.u8() === 2) r.take(1);
    } else {
      const flags = r.u32();
      if ((flags >>> 5) & 1) { r.u8(); tex = r.u32(); }
      let at = r.p;                     // the fields between vary; the alpha mode follows a fixed marker
      while (at < data.length - 2 && !(data[at] === 9 && data[at + 1] === 1 && data[at + 2] === 0)) at++;
      if (at >= data.length - 2) return [tex, -1];
      r.p = at + 3;
    }
    const mode = r.u8();
    if (mode === 1) return [tex, Math.max(0.05, r.u8() / 255)];
    return [tex, mode === 2 ? -2 : -1];
  } catch {
    return [tex, -1];
  }
});

export async function texturePng(id) {
  const data = await fetchGroup(TEXTURES, id);
  let at = 0;
  while (at < data.length && !(data[at] === 0x89 && data[at + 1] === 0x50 && data[at + 2] === 0x4e && data[at + 3] === 0x47)) at++;
  const size = new DataView(data.buffer, data.byteOffset).getUint32(at - 4);
  return new Blob([data.slice(at, at + size)], { type: 'image/png' });
}

// ---------- models ----------
function half(h) {
  const e = (h >> 10) & 31, f = h & 1023, sign = h & 0x8000 ? -1 : 1;
  if (e === 0) return sign * f * 2 ** -24;
  return e === 31 ? 0 : sign * (1 + f / 1024) * 2 ** (e - 15);
}

/** -> list of {material, positions, uvs, colours, idx} in the game's own axes (y up) */
export const mesh = (id) => memo('mesh' + id, async () => {
  try {
    const r = new Reader(await fetchGroup(MODELS, id));
    r.u8();
    const version = r.u8();
    r.u8();
    const meshes = r.u8();
    r.take(4);
    if (version >= 5) r.u8();
    if (version <= 3) throw new Error('old model version ' + version);
    const flags = r.u8(), format = r.u8();
    r.le16();
    const count = r.le32();
    const shorts = (n) => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = r.le16(); return a; };
    let positions = [], uvs = [], colours = null, alpha = null;
    if (flags & 1) {
      positions = new Float32Array(count * 3);
      for (let i = 0; i < count * 3; i++) {
        if (format === 0) { positions[i] = r.v.getInt16(r.p, true); r.p += 2; }
        else { positions[i] = r.v.getFloat32(r.p); r.p += 4; }
      }
      r.take(count * 7);
      uvs = new Float32Array(count * 2);
      for (let i = 0; i < count * 2; i++) uvs[i] = half(r.le16());
    }
    if (flags & 8) r.take(2 * count);
    if (flags & 32) for (let i = 0; i < count; i++) { r.take(2 * r.le16()); r.take(r.le16()); }
    if (flags & 1) { colours = shorts(count); alpha = r.take(count); }
    if (flags & 4) r.take(2 * count);
    const out = [];
    for (let m = 0; m < meshes; m++) {
      const meshFlags = r.u8();
      r.take(4);
      const material = r.le16() - 1;
      r.u8();
      const n = r.le16();
      let idx = count <= 0xffff ? shorts(n) : Array.from({ length: n }, () => r.le32());
      if (meshFlags & 16) continue;
      if (alpha) {
        const seen = [];
        for (let i = 0; i < n - 2; i += 3) if (alpha[idx[i]] || alpha[idx[i + 1]]) seen.push(idx[i], idx[i + 1], idx[i + 2]);
        idx = seen;
      }
      out.push({ material, positions, uvs, colours, idx });
    }
    return out;
  } catch (e) {
    console.warn('model', id, e.message);
    return [];
  }
});

// ---------- a batch of triangles that share a texture ----------
// vertex: x y z (float32), u v (float32), r g b a (bytes) = 24 bytes
export class Batches {
  constructor() { this.map = new Map(); }
  get(tex, alpha) {
    const key = tex + ' ' + alpha;
    let b = this.map.get(key);
    if (!b) this.map.set(key, b = { tex, alpha, n: 0, f: new Float32Array(1536), idx: [] });
    return b;
  }
  static vertex(b, x, y, z, u, v, c) {
    if ((b.n + 1) * 6 > b.f.length) { const bigger = new Float32Array(b.f.length * 2); bigger.set(b.f); b.f = bigger; }
    const o = b.n * 6;
    b.f[o] = x; b.f[o + 1] = y; b.f[o + 2] = z; b.f[o + 3] = u; b.f[o + 4] = v;
    new Uint8Array(b.f.buffer, (o + 5) * 4, 4).set([c[0] * 255, c[1] * 255, c[2] * 255, 255]);
    return b.n++;
  }
  done() {
    return [...this.map.values()].filter((b) => b.idx.length).map((b) => ({
      tex: b.tex, alpha: b.alpha, vertices: b.f.slice(0, b.n * 6), indices: Uint32Array.from(b.idx),
    }));
  }
}

// ---------- the map square ----------
// the points of a tile, anticlockwise from its north west corner, then its middle
const POINTS = [[0, 1], [0.5, 1], [1, 1], [1, 0.5], [1, 0], [0.5, 0], [0, 0], [0, 0.5], [0.5, 0.5]];
const SHAPES = {
  0: [[0, 2, 4, 6], []], 4: [[0, 4, 6], [0, 2, 4]], 8: [[0, 1, 6], [1, 2, 4, 6]], 12: [[1, 2, 4], [0, 1, 4, 6]],
  16: [[1, 2, 4, 6], [0, 1, 6]], 20: [[0, 1, 4, 6], [1, 2, 4]], 24: [[0, 1, 5, 6], [1, 2, 4, 5]],
  28: [[5, 6, 7], [2, 4, 5, 7, 0]], 32: [[2, 4, 5, 7, 0], [5, 6, 7]], 36: [[0, 4, 6], [0, 2, 4]],
  40: [[0, 4, 6], [0, 2, 4]], 44: [[4, 6, 8], [8, 6, 0, 2, 4]],
};

function shape(n) {
  let base = n - (n % 4), turn = n % 4;
  if (!SHAPES[base]) base = 0;
  turn += base === 36 ? 1 : base === 40 ? 3 : 0;
  return SHAPES[base].map((part) => part.map((p) => (p === 8 ? 8 : (p + turn * 2) % 8)));
}

function readTiles(data) {           // four levels of 66 x 66 tiles (one tile of border all round)
  const r = new Reader(data), levels = [];
  if (data[0] === 106) r.take(5);
  while (r.p < data.length) {
    const level = r.u8();
    if (level > 3) break;
    const out = [];
    for (let i = 0; i < 66 * 66; i++) {
      const flags = r.u8(), height = r.u16();
      const tile = { flags, height, rest: null };
      if (flags & 1) {
        const water = flags & 16 ? r.u16() : 0;
        const under = r.varushort(), colour = under ? r.u16() : 0, over = r.varushort();
        if (flags & 16) r.varushort();
        const form = over ? r.u8() : 0;
        if (over && flags & 16) r.varushort();
        tile.rest = { water, under, colour, over, form };
      }
      out.push(tile);
    }
    levels[level] = out;
  }
  return levels;
}

function readLocations(data) {
  const r = new Reader(data), out = [];
  const tailed = () => {
    let total = 0, v;
    do { v = r.varushort(); total += v; } while (v === 32767);
    return total;
  };
  let id = -1;
  while (r.p < data.length) {
    const step = tailed();
    if (!step) break;
    id += step;
    let place = 0;
    for (let s = r.varushort(); s; s = r.varushort()) {
      place += s - 1;
      const info = r.u8(), extra = {};
      if (info & 128) {
        const flags = r.u8();
        if (flags & 1) r.take(8);
        if (flags & 2) extra.tx = r.s16();
        if (flags & 4) extra.ty = r.s16();
        if (flags & 8) extra.tz = r.s16();
        if (flags & 16) extra.s = r.u16() / 128;
        if (flags & 32) extra.sx = r.u16() / 128;
        if (flags & 64) extra.sy = r.u16() / 128;
        if (flags & 128) extra.sz = r.u16() / 128;
      }
      out.push({ id, x: (place >> 6) & 63, z: place & 63, level: (place >> 12) & 3, kind: (info >> 2) & 31, turn: info & 3, extra });
    }
  }
  return out;
}

export const squares = () => table(MAPS).then((t) => [...t.keys()].map((g) => [g & 127, g >> 7]));

/** the triangles of levels 0..top of one map square, positions relative to its south west corner */
export async function square(sx, sy, top) {
  const parts = await files(MAPS, sx | (sy << 7));
  if (!parts.has(5)) return { batches: [], ground: 0 };
  const levels = readTiles(parts.get(5)), batches = new Batches();

  const heights = [], total = new Float64Array(66 * 66);
  for (let level = 0; level < 4; level++) {
    const data = levels[level];
    for (let i = 0; i < 66 * 66; i++) {
      let step = 0;
      if (data) step = data[i].flags & 16 && data[i].rest ? data[i].rest.water : data[i].height;
      total[i] += step === 1 ? 0 : step || 30;
    }
    heights.push(total.map((v) => (v * TILE) / 16));
  }
  const height = (level, x, z) => {   // x, z in tiles from the square's south west corner
    const h = heights[level];
    const ix = Math.min(63, Math.max(-1, Math.floor(x))), iz = Math.min(63, Math.max(-1, Math.floor(z)));
    const fx = Math.min(1, Math.max(0, x - ix)), fz = Math.min(1, Math.max(0, z - iz));
    const at = (a, b) => h[(a + 1) * 66 + b + 1];
    return (at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx) * (1 - fz) + (at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx) * fz;
  };

  for (let level = 0; level <= top; level++) {
    const data = levels[level];
    if (!data) continue;
    for (let x = 0; x < 64; x++) {
      for (let z = 0; z < 64; z++) {
        const { rest } = data[(x + 1) * 66 + z + 1];
        if (!rest) continue;
        const [overPoints, underPoints] = rest.over ? shape(rest.form) : [[], [0, 2, 4, 6]];
        const layers = [];
        let covered = false;
        if (rest.under && underPoints.length) {
          const f = await floor(1, rest.under - 1);
          // the tile's colour has the map's shading baked in; keep it from going fully black
          if (f.colour) layers.push([underPoints, rgb(rest.colour).map((c, i) => Math.max(c, f.colour[i] * 0.65)), f]);
        }
        if (rest.over && overPoints.length) {
          const f = await floor(4, rest.over - 1);
          if (f.colour || (await textureOf(f.material))[0]) { layers.push([overPoints, f.colour || [1, 1, 1], f]); covered = true; }
        }
        if (layers.length === 1 && overPoints.length && !covered) layers[0][0] = [0, 2, 4, 6];
        for (const [points, tint, f] of layers) {
          const b = batches.get((await textureOf(f.material))[0], -3), spread = Math.max(64, f.tiling) / 128;
          const first = b.n;
          for (const p of points) {
            const px = x + POINTS[p][0], pz = z + POINTS[p][1];
            Batches.vertex(b, px * TILE, height(level, px, pz), pz * TILE, (sx * 64 + px) / spread, (sy * 64 + pz) / spread, tint);
          }
          for (let i = 1; i < points.length - 1; i++) b.idx.push(first, first + i, first + i + 1);
        }
      }
    }
  }

  const placed = parts.has(0) ? readLocations(parts.get(0)).filter((p) => p.level <= top) : [];
  const ids = [...new Set(placed.map((p) => p.id))];
  const defs = new Map();
  await Promise.all(ids.map(async (id) => {
    let d = await loc(id);
    if (!d.models) {                  // an object that changes with progress: show its default
      const morph = d.morphs_1 || d.morphs_2 || d.morphs_1_v2 || d.morphs_2_v2;
      if (morph) {
        for (const other of [morph.default, ...morph.options]) {
          if (other >= 0 && other < 0x7fffffff && other !== 65535) {
            const o = await loc(other);
            if (o.models) { d = o; break; }
          }
        }
      }
    }
    defs.set(id, d);
  }));
  const wanted = new Set();
  for (const d of defs.values()) for (const e of d.models || []) for (const m of e.values) wanted.add(m);
  const meshes = new Map();
  await Promise.all([...wanted].map(async (m) => {
    const made = await mesh(m);
    meshes.set(m, made);
    for (const part of made) await textureOf(part.material);
  }));

  for (const p of placed) {
    const d = defs.get(p.id);
    if (!d.models) continue;
    const wantedKind = p.kind >= 4 && p.kind <= 8 ? 4 : p.kind === 11 ? 10 : p.kind;
    const entry = d.models.find((e) => e.type === wantedKind);
    if (!entry) continue;
    let wide = d.width ?? 1, long = d.length ?? 1;
    if (p.turn % 2) [wide, long] = [long, wide];
    const recolour = new Map(d.color_replacements || []), retexture = new Map(d.material_replacements || []);
    const turns = p.kind === 2 ? [p.turn + 4, (p.turn + 1) % 4] : [p.turn];
    const base = height(p.level, p.x + wide / 2, p.z + long / 2);
    const follows = [0, 1, 2, 3, 9, 22].includes(p.kind);
    const e = p.extra;
    const sc = ['X', 'Y', 'Z'].map((a) => ((d['scale' + a] ?? 128) / 128) * (e.s ?? 1) * (e['s' + a.toLowerCase()] ?? 1));
    const move = ['X', 'Y', 'Z'].map((a) => (d['translate' + a] ?? 0) * 4 + (e['t' + a.toLowerCase()] ?? 0));
    for (const turn of turns) {
      const mirror = Boolean(d.mirror) !== turn > 3;
      const angle = ((turn % 4) * Math.PI) / 2 + (p.kind === 11 ? Math.PI / 4 : 0);
      const c = Math.cos(angle), s = Math.sin(angle);
      for (const id of entry.values) {
        for (const part of meshes.get(id)) {
          const material = retexture.get(part.material) ?? part.material;
          const [tex, alpha] = await textureOf(material);
          const b = batches.get(tex, alpha), made = new Map(), { positions, uvs, colours, idx } = part;
          for (const i of idx) {
            let v = made.get(i);
            if (v === undefined) {
              let px = positions[i * 3] * sc[0], pz = (mirror ? -positions[i * 3 + 2] : positions[i * 3 + 2]) * sc[2];
              const py = positions[i * 3 + 1] * sc[1];
              [px, pz] = [px * c + pz * s, -px * s + pz * c];
              const wx = (p.x + wide / 2) * TILE + px + move[0], wz = (p.z + long / 2) * TILE + pz + move[2];
              const floorY = follows ? height(p.level, wx / TILE, wz / TILE) : base;
              const colour = colours ? colours[i] : 127;
              v = Batches.vertex(b, wx, floorY + py - move[1], wz, uvs[i * 2], uvs[i * 2 + 1], rgb(recolour.get(colour) ?? colour));
              made.set(i, v);
            }
            b.idx.push(v);
          }
        }
      }
    }
  }
  return { batches: batches.done(), ground: height(0, 32, 32) };
}
