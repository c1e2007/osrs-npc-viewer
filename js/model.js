// Decoding of the compact model files made by the extractor, plus the
// classic OSRS frame animation maths (ported from RuneLite's cache library, BSD-2).

export async function fetchGz(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  const ds = new DecompressionStream('gzip');
  const buf = await new Response(res.body.pipeThrough(ds)).arrayBuffer();
  return new DataView(buf);
}

export function parseModel(dv) {
  let p = 0;
  const u8 = () => dv.getUint8(p++);
  const i8 = () => dv.getInt8(p++);
  const u16 = () => { const v = dv.getUint16(p); p += 2; return v; };
  const i16 = () => { const v = dv.getInt16(p); p += 2; return v; };
  const i32 = () => { const v = dv.getInt32(p); p += 4; return v; };
  if (i32() !== 0x4F4D3031) throw new Error('bad model');
  const vc = i32(), fc = i32(), flags = u8(); i8();
  const big = flags & 32;
  const vx = new Int32Array(vc), vy = new Int32Array(vc), vz = new Int32Array(vc);
  for (let i = 0; i < vc; i++) {
    if (big) { vx[i] = i32(); vy[i] = i32(); vz[i] = i32(); }
    else { vx[i] = i16(); vy[i] = i16(); vz[i] = i16(); }
  }
  const bigI = vc > 65535;
  const fa = new Int32Array(fc), fb = new Int32Array(fc), fcc = new Int32Array(fc);
  for (let i = 0; i < fc; i++) {
    if (bigI) { fa[i] = i32(); fb[i] = i32(); fcc[i] = i32(); }
    else { fa[i] = u16(); fb[i] = u16(); fcc[i] = u16(); }
  }
  const color = new Uint16Array(fc);
  for (let i = 0; i < fc; i++) color[i] = u16();
  const alpha = new Uint8Array(fc);
  if (flags & 1) for (let i = 0; i < fc; i++) alpha[i] = u8();
  const tex = new Int16Array(fc).fill(-1);
  if (flags & 2) for (let i = 0; i < fc; i++) tex[i] = i16();
  const rtype = new Uint8Array(fc);
  if (flags & 4) for (let i = 0; i < fc; i++) rtype[i] = u8();
  const vgroup = new Int32Array(vc).fill(-1);
  if (flags & 8) for (let i = 0; i < vc; i++) { const g = (flags & 128) ? u16() : u8(); vgroup[i] = g === 65535 ? -1 : g; }
  const agroup = new Int16Array(fc).fill(-1);
  if (flags & 16) for (let i = 0; i < fc; i++) agroup[i] = u8();
  return { vc, fc, vx, vy, vz, fa, fb, fc3: fcc, color, alpha, tex, rtype, vgroup, agroup };
}

// Merge several model parts into one, applying recolours/retextures and scale.
export function mergeModels(parts, recolor, retexture, sx = 128, sy = 128, sz = 128) {
  let vc = 0, fc = 0;
  for (const m of parts) { vc += m.vc; fc += m.fc; }
  const out = {
    vc, fc,
    vx: new Int32Array(vc), vy: new Int32Array(vc), vz: new Int32Array(vc),
    fa: new Int32Array(fc), fb: new Int32Array(fc), fc3: new Int32Array(fc),
    color: new Uint16Array(fc), alpha: new Uint8Array(fc), tex: new Int16Array(fc),
    rtype: new Uint8Array(fc), vgroup: new Int32Array(vc), agroup: new Int16Array(fc),
  };
  let vo = 0, fo = 0;
  for (const m of parts) {
    for (let i = 0; i < m.vc; i++) {
      out.vx[vo + i] = Math.trunc(m.vx[i] * sx / 128);
      out.vy[vo + i] = Math.trunc(m.vy[i] * sy / 128);
      out.vz[vo + i] = Math.trunc(m.vz[i] * sz / 128);
      out.vgroup[vo + i] = m.vgroup[i];
    }
    for (let i = 0; i < m.fc; i++) {
      out.fa[fo + i] = m.fa[i] + vo; out.fb[fo + i] = m.fb[i] + vo; out.fc3[fo + i] = m.fc3[i] + vo;
      let c = m.color[i], t = m.tex[i];
      for (let k = 0; k < recolor.length; k += 2) if (recolor[k] === c) { c = recolor[k + 1]; break; }
      if (t !== -1) for (let k = 0; k < retexture.length; k += 2) if (retexture[k] === t) { t = retexture[k + 1]; break; }
      out.color[fo + i] = c; out.tex[fo + i] = t;
      out.alpha[fo + i] = m.alpha[i]; out.rtype[fo + i] = m.rtype[i]; out.agroup[fo + i] = m.agroup[i];
    }
    vo += m.vc; fo += m.fc;
  }
  // vertex groups (labels) -> lists of vertices
  let maxG = -1;
  for (let i = 0; i < vc; i++) if (out.vgroup[i] > maxG) maxG = out.vgroup[i];
  out.groups = [];
  for (let g = 0; g <= maxG; g++) out.groups.push([]);
  for (let i = 0; i < vc; i++) if (out.vgroup[i] >= 0) out.groups[out.vgroup[i]].push(i);
  let maxA = -1;
  for (let i = 0; i < fc; i++) if (out.agroup[i] > maxA) maxA = out.agroup[i];
  out.alphaGroups = [];
  for (let g = 0; g <= maxA; g++) out.alphaGroups.push([]);
  for (let i = 0; i < fc; i++) if (out.agroup[i] >= 0) out.alphaGroups[out.agroup[i]].push(i);
  out.baseX = out.vx.slice(); out.baseY = out.vy.slice(); out.baseZ = out.vz.slice();
  out.baseAlpha = out.alpha.slice();
  return out;
}

// --- colours -------------------------------------------------------------
const palette = new Uint32Array(65536);
(function buildPalette() {
  const brightness = 0.6;
  for (let hsl = 0; hsl < 65536; hsl++) {
    const hue = ((hsl >> 10) & 63) / 64 + 1 / 128;
    const sat = ((hsl >> 7) & 7) / 8 + 1 / 16;
    const lum = (hsl & 127) / 128;
    const chroma = (1 - Math.abs(2 * lum - 1)) * sat;
    const x = chroma * (1 - Math.abs(((hue * 6) % 2) - 1));
    const l = lum - chroma / 2;
    let r = l, g = l, b = l;
    switch (Math.floor(hue * 6)) {
      case 0: r += chroma; g += x; break;
      case 1: g += chroma; r += x; break;
      case 2: g += chroma; b += x; break;
      case 3: b += chroma; g += x; break;
      case 4: b += chroma; r += x; break;
      default: r += chroma; b += x; break;
    }
    let R = Math.min(255, Math.floor(r * 256)), G = Math.min(255, Math.floor(g * 256)), B = Math.min(255, Math.floor(b * 256));
    R = Math.floor(Math.pow(R / 256, brightness) * 256);
    G = Math.floor(Math.pow(G / 256, brightness) * 256);
    B = Math.floor(Math.pow(B / 256, brightness) * 256);
    palette[hsl] = (Math.min(255, R) << 16) | (Math.min(255, G) << 8) | Math.min(255, B);
  }
})();
export function hslToRgb(hsl) { return palette[hsl & 0xFFFF]; }

// --- animation ---------------------------------------------------------
const SINE = new Int32Array(2048), COSINE = new Int32Array(2048);
for (let i = 0; i < 2048; i++) {
  SINE[i] = Math.trunc(65536 * Math.sin(i * 0.0030679615));
  COSINE[i] = Math.trunc(65536 * Math.cos(i * 0.0030679615));
}

export function resetAnim(m) {
  m.vx.set(m.baseX); m.vy.set(m.baseY); m.vz.set(m.baseZ); m.alpha.set(m.baseAlpha);
}

// frame: { n, idx:Int.., x, y, z }, fm: { t:[types], m:[[labels]] }
export function applyFrame(m, frame, fm) {
  let ox = 0, oy = 0, oz = 0;
  const X = m.vx, Y = m.vy, Z = m.vz, groups = m.groups;
  for (let k = 0; k < frame.n; k++) {
    const id = frame.idx[k];
    const type = fm.t[id], labels = fm.m[id];
    const dx = frame.x[k], dy = frame.y[k], dz = frame.z[k];
    if (type === 0) {
      let cnt = 0; ox = 0; oy = 0; oz = 0;
      for (const l of labels) {
        if (l >= groups.length) continue;
        for (const v of groups[l]) { ox += X[v]; oy += Y[v]; oz += Z[v]; cnt++; }
      }
      if (cnt > 0) { ox = dx + Math.trunc(ox / cnt); oy = dy + Math.trunc(oy / cnt); oz = dz + Math.trunc(oz / cnt); }
      else { ox = dx; oy = dy; oz = dz; }
    } else if (type === 1) {
      for (const l of labels) {
        if (l >= groups.length) continue;
        for (const v of groups[l]) { X[v] += dx; Y[v] += dy; Z[v] += dz; }
      }
    } else if (type === 2 && fm.r4096) {
      // 2012-era caches: angles use 4096 steps per circle
      const k = Math.PI * 2 / 4096;
      const ax = (dx & 4095) * k, ay = (dy & 4095) * k, az = (dz & 4095) * k;
      const sx = Math.sin(ax), cx = Math.cos(ax), sy = Math.sin(ay), cy = Math.cos(ay), sz = Math.sin(az), cz = Math.cos(az);
      for (const l of labels) {
        if (l >= groups.length) continue;
        for (const v of groups[l]) {
          let x = X[v] - ox, y = Y[v] - oy, z = Z[v] - oz, t;
          if (az !== 0) { t = sz * y + cz * x; y = cz * y - sz * x; x = t; }
          if (ax !== 0) { t = cx * y - sx * z; z = sx * y + cx * z; y = t; }
          if (ay !== 0) { t = sy * z + cy * x; z = cy * z - sy * x; x = t; }
          X[v] = Math.round(x) + ox; Y[v] = Math.round(y) + oy; Z[v] = Math.round(z) + oz;
        }
      }
    } else if (type === 2) {
      const rx = (dx & 255) * 8, ry = (dy & 255) * 8, rz = (dz & 255) * 8;
      for (const l of labels) {
        if (l >= groups.length) continue;
        for (const v of groups[l]) {
          let x = X[v] - ox, y = Y[v] - oy, z = Z[v] - oz, t;
          if (rz !== 0) { const s = SINE[rz], c = COSINE[rz]; t = (s * y + c * x) >> 16; y = (c * y - s * x) >> 16; x = t; }
          if (rx !== 0) { const s = SINE[rx], c = COSINE[rx]; t = (c * y - s * z) >> 16; z = (s * y + c * z) >> 16; y = t; }
          if (ry !== 0) { const s = SINE[ry], c = COSINE[ry]; t = (s * z + c * x) >> 16; z = (c * z - s * x) >> 16; x = t; }
          X[v] = x + ox; Y[v] = y + oy; Z[v] = z + oz;
        }
      }
    } else if (type === 3) {
      for (const l of labels) {
        if (l >= groups.length) continue;
        for (const v of groups[l]) {
          X[v] = Math.trunc(dx * (X[v] - ox) / 128) + ox;
          Y[v] = Math.trunc(dy * (Y[v] - oy) / 128) + oy;
          Z[v] = Math.trunc(dz * (Z[v] - oz) / 128) + oz;
        }
      }
    } else if (type === 5) {
      for (const l of labels) {
        if (l >= m.alphaGroups.length) continue;
        for (const f of m.alphaGroups[l]) {
          let a = m.alpha[f] + dx * 8;
          m.alpha[f] = a < 0 ? 0 : a > 255 ? 255 : a;
        }
      }
    }
  }
}

// Frame archive file: u16 count (top bit set = 2-byte index), then per frame: u16 file, u16 framemap, u16 n, n * (u8/u16 idx, i16 x, i16 y, i16 z)
export function parseFrames(dv) {
  let p = 0;
  let count = dv.getUint16(p); p += 2;
  const wide = (count & 0x8000) !== 0; // newer caches: transform index is 2 bytes
  count &= 0x7FFF;
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const file = dv.getUint16(p), fm = dv.getUint16(p + 2), n = dv.getUint16(p + 4); p += 6;
    const idx = new Uint16Array(n), x = new Int16Array(n), y = new Int16Array(n), z = new Int16Array(n);
    for (let k = 0; k < n; k++) {
      if (wide) { idx[k] = dv.getUint16(p); p += 2; } else { idx[k] = dv.getUint8(p); p += 1; }
      x[k] = dv.getInt16(p); y[k] = dv.getInt16(p + 2); z[k] = dv.getInt16(p + 4); p += 6;
    }
    out.set(file, { fm, n, idx, x, y, z });
  }
  return out;
}
