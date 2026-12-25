import java.util.*;
import net.runelite.cache.definitions.ModelDefinition;

/** Decoders for the 2012-2013 RuneScape (RT5/HD) cache formats. Format reference: github.com/skillbert/rsmv */
public class RsDecode
{
	static class In
	{
		final byte[] b; int p;
		In(byte[] b) { this.b = b; }
		In(byte[] b, int p) { this.b = b; this.p = p; }
		int u8() { return b[p++] & 255; }
		int s8() { return b[p++]; }
		int u16() { return u8() << 8 | u8(); }
		int s16() { return (short) u16(); }
		int u24() { return u8() << 16 | u16(); }
		int i32() { return u16() << 16 | u16(); }
		int smart() { return (b[p] & 128) == 0 ? u8() : u16() - 32768; }
		int ssmart() { return (b[p] & 128) == 0 ? u8() - 64 : u16() - 49152; }
		int big() { return (b[p] & 128) == 0 ? u16() : i32() & 0x7fffffff; }
		String str() { int s = p; while (b[p] != 0) p++; String r = new String(b, s, p - s, java.nio.charset.Charset.forName("windows-1252")); p++; return r; }
		void skip(int n) { p += n; }
		boolean end() { return p >= b.length; }
	}

	static class Model { ModelDefinition md; int version, extra, flabAt, flabLen; int[] vlabel; int[] flabel; }

	/** header = true for the newer layout that starts with three header bytes (2013). */
	static Model model(byte[] d, boolean header)
	{
		int[] e = {d.length};
		java.util.function.IntUnaryOperator f = n -> { e[0] -= n; int v = 0; for (int i = 0; i < n; i++) v = v << 8 | (d[e[0] + i] & 255); return v; };
		int version = 12, colanim = 0, vdata = -1, footbytes = 65535;
		if (!header) footbytes = f.applyAsInt(2);
		if (header) { colanim = f.applyAsInt(2); vdata = f.applyAsInt(2); }
		boolean ffff = footbytes == 65535;
		int uvcount = ffff ? f.applyAsInt(2) : 0;
		int idxsize = ffff ? f.applyAsInt(2) : footbytes;
		int zsize = f.applyAsInt(2), ysize = f.applyAsInt(2), xsize = f.applyAsInt(2);
		boolean hasbones = f.applyAsInt(1) == 1;
		boolean hasmat = ffff && f.applyAsInt(1) == 1;
		boolean flag3 = f.applyAsInt(1) == 1;
		boolean hasalpha = f.applyAsInt(1) == 1;
		int priority = f.applyAsInt(1);
		int extra = f.applyAsInt(1);
		int texn = f.applyAsInt(header ? 2 : 1);
		int fc = f.applyAsInt(2), vc = f.applyAsInt(2);
		In in = new In(d);
		if (header) { in.u8(); in.u8(); version = in.u8(); }
		else
		{
			if ((extra & 8) != 0) version = f.applyAsInt(1);
			vdata = (extra & 16) != 0 ? f.applyAsInt(2) : vc;
		}
		if (ffff) for (int i = 0; i < texn; i++) in.u8();
		int vflags = in.p; in.p += vc;
		int rtype = -1; if (ffff && (extra & 1) != 0) { rtype = in.p; in.p += fc; }
		int tritype = in.p; in.p += fc;
		int prio = -1; if (priority == 255) { prio = in.p; in.p += fc; }
		int flab = -1, flabLen = header ? colanim : fc; if (flag3) { flab = in.p; in.p += flabLen; }
		int mode2 = -1; if (!ffff && (extra & 1) != 0) { mode2 = in.p; in.p += fc; }
		int vlab = -1; if (hasbones) { vlab = in.p; in.p += vdata; }
		int alpha = -1; if (hasalpha) { alpha = in.p; in.p += fc; }
		In idx = new In(d, in.p); in.p += idxsize;
		int mat = -1; if (ffff && hasmat) { mat = in.p; in.p += fc * 2; }
		in.p += uvcount;
		In col = new In(d, in.p); in.p += fc * 2;
		if (!ffff) in.p += texn * 6;
		In xs = new In(d, in.p), ys = new In(d, in.p + xsize), zs = new In(d, in.p + xsize + ysize);
		if (in.p + xsize + ysize + zsize > d.length) throw new IllegalStateException("overrun");

		ModelDefinition m = new ModelDefinition();
		m.vertexCount = vc; m.faceCount = fc;
		m.vertexX = new int[vc]; m.vertexY = new int[vc]; m.vertexZ = new int[vc];
		int x = 0, y = 0, z = 0;
		for (int i = 0; i < vc; i++)
		{
			int fl = d[vflags + i];
			if ((fl & 1) != 0) x += xs.ssmart();
			if ((fl & 2) != 0) y += ys.ssmart();
			if ((fl & 4) != 0) z += zs.ssmart();
			m.vertexX[i] = x; m.vertexY[i] = y; m.vertexZ[i] = z;
		}
		if (xs.p != in.p + xsize || ys.p != in.p + xsize + ysize || zs.p != in.p + xsize + ysize + zsize) throw new IllegalStateException("vertex stream");
		if (version >= 13) for (int i = 0; i < vc; i++) { m.vertexX[i] = (m.vertexX[i] + 2) >> 2; m.vertexY[i] = (m.vertexY[i] + 2) >> 2; m.vertexZ[i] = (m.vertexZ[i] + 2) >> 2; }
		m.faceIndices1 = new int[fc]; m.faceIndices2 = new int[fc]; m.faceIndices3 = new int[fc];
		int a = 0, b = 0, c = 0, last = 0;
		for (int i = 0; i < fc; i++)
		{
			int t = d[tritype + i] & 7;
			if (t == 1) { a = last + idx.ssmart(); b = a + idx.ssmart(); c = b + idx.ssmart(); }
			else if (t == 2) { b = c; c = last + idx.ssmart(); }
			else if (t == 3) { a = c; c = last + idx.ssmart(); }
			else if (t == 4) { int s = a; a = b; b = s; c = last + idx.ssmart(); }
			else throw new IllegalStateException("face type " + t);
			last = c;
			if (a < 0 || b < 0 || c < 0 || a >= vc || b >= vc || c >= vc) throw new IllegalStateException("index range");
			m.faceIndices1[i] = a; m.faceIndices2[i] = b; m.faceIndices3[i] = c;
		}
		m.faceColors = new short[fc];
		for (int i = 0; i < fc; i++) m.faceColors[i] = (short) col.u16();
		if (rtype >= 0) m.faceRenderTypes = Arrays.copyOfRange(d, rtype, rtype + fc);
		if (hasalpha) m.faceTransparencies = Arrays.copyOfRange(d, alpha, alpha + fc);
		if (mat >= 0)
		{
			In mi = new In(d, mat);
			m.faceTextures = new short[fc];
			for (int i = 0; i < fc; i++) m.faceTextures[i] = (short) (mi.u16() - 1);
		}
		Model r = new Model(); r.md = m; r.version = version;
		if (hasbones) r.vlabel = labels(d, vlab, vdata, vc, (extra & 16) != 0);
		if (flag3) r.flabel = labels(d, flab, flabLen, fc, flabLen != fc); r.extra = extra; r.flabAt = flab; r.flabLen = flabLen;
		return r;
	}

	/** Plain labels are one byte each with 255 = none. Smart labels are stored as label + 1. */
	static int[] labels(byte[] d, int off, int len, int n, boolean smart)
	{
		int[] l = new int[n];
		if (!smart) { for (int i = 0; i < n; i++) { int v = d[off + i] & 255; l[i] = v == 255 ? -1 : v; } return l; }
		In in = new In(d, off);
		for (int i = 0; i < n; i++) l[i] = in.smart() - 1;
		if (in.p != off + len) throw new IllegalStateException("label stream " + len + " " + n);
		return l;
	}

	static class Base { int[] types; int[][] labels; }

	static Base base(byte[] d, boolean wide)
	{
		In in = new In(d);
		int n = wide ? in.u16() : in.u8();
		Base r = new Base(); r.types = new int[n]; r.labels = new int[n][];
		for (int i = 0; i < n; i++) r.types[i] = in.u8();
		in.p += n;       // shadow flags
		in.p += 2 * n;   // model part masks
		for (int i = 0; i < n; i++) r.labels[i] = new int[wide ? in.smart() : in.u8()];
		for (int i = 0; i < n; i++) for (int k = 0; k < r.labels[i].length; k++) r.labels[i][k] = wide ? in.smart() : in.u8();
		baseLeft = d.length - in.p;
		return r;
	}
	static int baseLeft;

	static class Frame { int fm, n; int[] idx = new int[1024], x = new int[1024], y = new int[1024], z = new int[1024]; }

	/** Returns null if the data does not decode exactly. */
	static Frame frame(byte[] d, Map<Integer, Base> bases)
	{
		In in = new In(d);
		int ver = in.u8();
		int fm = in.u16();
		Base base = bases.get(fm);
		if (base == null) return null;
		int n = ver >= 2 ? in.u16() : in.u8();
		if (n > base.types.length) return null;
		In data = new In(d, in.p + n);
		Frame r = new Frame(); r.fm = fm;
		int lastUsed = -1;
		for (int i = 0; i < n; i++)
		{
			int fl = d[in.p + i] & 255;
			if (fl == 0) continue;
			int t = base.types[i];
			if (t != 0) for (int k = i - 1; k > lastUsed; k--) if (base.types[k] == 0) { r.idx[r.n] = k; r.n++; break; }
			int def = t == 3 ? 128 : 0;
			r.idx[r.n] = i;
			r.x[r.n] = (fl & 1) != 0 ? data.ssmart() : def;
			r.y[r.n] = (fl & 2) != 0 ? data.ssmart() : def;
			r.z[r.n] = (fl & 4) != 0 ? data.ssmart() : def;
			r.n++;
			lastUsed = i;
			// colour transforms (type 7) store a second value for each flagged component
			if (t == 7 && ver >= 2) for (int k = 0; k < 3; k++) if ((fl >> k & 1) != 0) data.ssmart();
		}
		return data.p == d.length ? r : null;
	}

	static class Seq { int[] frames, lengths; int step = -1, priority = -1; }

	static Seq seq(byte[] d)
	{
		In in = new In(d); Seq s = new Seq();
		while (true)
		{
			int op = in.u8();
			if (op == 0) return s;
			switch (op)
			{
				case 1: { int n = in.u16(); s.lengths = new int[n]; s.frames = new int[n];
					for (int i = 0; i < n; i++) s.lengths[i] = in.u16();
					for (int i = 0; i < n; i++) s.frames[i] = in.u16();
					for (int i = 0; i < n; i++) s.frames[i] |= in.u16() << 16; break; }
				case 2: s.step = in.u16(); break;
				case 3: in.skip(in.u8()); break;
				case 4: case 14: case 15: case 16: case 18: break;
				case 5: s.priority = in.u8(); break;
				case 8: case 9: case 10: case 11: case 17: case 22: case 27: in.u8(); break;
				case 6: case 7: case 19: case 24: case 25: in.u16(); break;
				case 12: { int n = in.u8(); in.p += 4 * n; break; }
				case 13: { int n = in.u16(); for (int i = 0; i < n; i++) { int k = in.u8(); if (k > 0) in.p += 3 + 2 * (k - 1); } break; }
				case 20: in.p += 5; break;
				case 26: in.p += 4; break;
				case 112: { int n = in.u16(); in.p += 4 * n; break; }
				case 119: in.p += 3; break;
				case 120: in.p += 6; break;
				case 249: extras(in); break;
				default: throw new IllegalStateException("seq opcode " + op);
			}
		}
	}

	static void extras(In in)
	{
		int n = in.u8();
		for (int i = 0; i < n; i++) { int t = in.u8(); in.u24(); if (t == 1) in.str(); else in.i32(); }
	}

	static void modelMorphs(In in)
	{
		in.u16(); in.u16(); in.u16(); int fl = in.u8();
		if ((fl & 1) != 0) for (int i = in.u8(); i > 0; i--) { in.u8(); for (int k = in.u8(); k > 0; k--) { in.u16(); in.u16(); in.big(); int ex = in.u8(); in.p += Math.min(ex, 3); } }
		if ((fl & 2) != 0) for (int i = in.u8(); i > 0; i--) { in.u8(); for (int k = in.u8(); k > 0; k--) { in.u16(); in.u16(); in.big(); } }
		if ((fl & 4) != 0) for (int i = in.u8(); i > 0; i--) { in.u8(); in.skip(8 * in.u8()); }
		if ((fl & 8) != 0) for (int i = in.u8(); i > 0; i--) { in.u8(); in.skip(8 * in.u8()); }
		if ((fl & 16) != 0) for (int i = in.u8(); i > 0; i--) { in.u8(); in.skip(8 * in.u8()); }
		in.u16();
	}

	static class Def
	{
		String name = ""; int[] models; int combat = -1, size = 1, sizeY = 1, sx = 128, sy = 128, sz = 128, ambient, contrast, bas = -1, anim = -1;
		List<Integer> recol = new ArrayList<>(), retex = new ArrayList<>();
	}

	static void pairs(In in, List<Integer> l) { l.clear(); for (int i = in.u8() * 2; i > 0; i--) l.add(in.u16()); }

	static Def npc(byte[] d)
	{
		In in = new In(d); Def r = new Def();
		while (true)
		{
			int op = in.u8();
			if (op == 0) return r;
			if (op >= 30 && op < 35 || op >= 150 && op < 155) { in.str(); continue; }
			if (op >= 170 && op < 176) { in.u16(); continue; }
			switch (op)
			{
				case 1: { r.models = new int[in.smart()]; for (int i = 0; i < r.models.length; i++) { r.models[i] = in.big(); if (r.models[i] == 65535) r.models[i] = -1; } break; }
				case 2: r.name = in.str(); break;
				case 3: in.str(); break;
				case 12: r.size = in.u8(); break;
				case 26: case 27: in.u16(); break;
				case 40: pairs(in, r.recol); break;
				case 41: pairs(in, r.retex); break;
				case 42: in.skip(in.u8()); break;
				case 44: case 45: in.u16(); break;
				case 60: { for (int i = in.smart(); i > 0; i--) in.big(); break; }
				case 93: case 99: case 107: case 109: case 111: case 141: case 143: case 158: case 159: case 162: case 169: case 178: case 182: case 185: break;
				case 95: r.combat = in.u16(); break;
				case 97: r.sx = r.sz = in.u16(); break;
				case 98: r.sy = in.u16(); break;
				case 100: r.ambient = in.s8(); break;
				case 101: r.contrast = in.s8() * 5; break;
				case 102: case 103: case 122: case 123: case 137: case 138: case 139: case 142: in.u16(); break;
				case 106: case 118: { in.u16(); in.u16(); if (op == 118) in.u16(); int n = in.u8(); in.p += 2 * n; in.u16(); in.u16(); break; }
				case 113: case 114: in.p += 2 + (op == 113 ? 2 : 0); break;
				case 115: in.p += 2; break;
				case 119: case 125: case 128: case 140: case 163: case 165: case 168: case 180: case 184: case 253: in.u8(); break;
				case 120: in.p += 7; break;
				case 121: in.skip(4 * in.u8()); break;
				case 127: r.bas = in.u16(); break;
				case 134: in.p += 9; break;
				case 135: case 136: in.p += 3; break;
				case 155: in.p += 4; break;
				case 160: { int n = in.smart(); for (int i = 0; i < n; i++) in.u16(); break; }
				case 164: in.p += 4; break;
				case 179: for (int i = 0; i < 6; i++) in.ssmart(); break;
				case 181: in.p += 3; break;
				case 186: case 189: modelMorphs(in); break;
				case 249: extras(in); break;
				default: throw new IllegalStateException("npc opcode " + op);
			}
		}
	}

	static Def loc(byte[] d)
	{
		In in = new In(d); Def r = new Def();
		while (true)
		{
			int op = in.u8();
			if (op == 0) return r;
			if (op >= 30 && op < 35 || op >= 150 && op < 155) { in.str(); continue; }
			if (op >= 190 && op < 196) { in.u16(); continue; }
			switch (op)
			{
				case 1: case 5:
				{
					int n = in.u8(); int[] first = null, pick = null;
					for (int i = 0; i < n; i++) { int type = in.s8(); int[] ms = new int[in.u8()]; for (int k = 0; k < ms.length; k++) ms[k] = in.big(); if (first == null) first = ms; if (type == 10) pick = ms; }
					r.models = pick != null ? pick : first;
					if (op == 5) for (int i = in.u8(); i > 0; i--) { in.big(); in.big(); }
					break;
				}
				case 2: r.name = in.str(); break;
				case 3: in.str(); break;
				case 14: r.size = in.u8(); break;
				case 15: r.sizeY = in.u8(); break;
				case 17: case 18: case 21: case 22: case 23: case 27: case 54: case 55: case 56: case 57: case 62: case 64: case 73: case 74: case 82: case 88: case 89: case 90: case 91: case 94: case 96: case 97: case 98: case 103: case 105: case 108: case 109: case 110: case 111: case 168: case 169: case 177: case 188: case 189: case 198: case 199: case 200: case 201: case 203: break;
				case 19: case 28: case 69: case 75: case 81: case 101: case 104: case 113: case 178: case 186: case 196: case 197: case 202: in.u8(); break;
				case 24: { r.anim = in.big(); if (r.anim == 65535) r.anim = -1; break; }
				case 29: r.ambient = in.s8(); break;
				case 39: r.contrast = in.s8() * 5; break;
				case 40: pairs(in, r.recol); break;
				case 41: pairs(in, r.retex); break;
				case 42: in.skip(in.u8()); break;
				case 44: case 45: case 60: case 68: case 102: case 107: case 164: case 165: case 166: case 167: in.u16(); break;
				case 65: r.sx = in.u16(); break;
				case 66: r.sy = in.u16(); break;
				case 67: r.sz = in.u16(); break;
				case 70: case 71: case 72: case 95: in.u16(); break;
				case 77: case 92: { in.u16(); in.u16(); if (op == 92) in.big(); int n = in.u8(); for (int i = 0; i <= n; i++) in.big(); break; }
				case 78: in.p += 3; break;
				case 79: { in.p += 5; int n = in.smart(); in.p += 2 * n; break; }
				case 93: in.p += 2; break;
				case 99: case 100: in.p += 3; break;
				case 106: { for (int i = in.u8(); i > 0; i--) { int v = in.big(); in.u8(); if (r.anim < 0) r.anim = v; } break; }
				case 160: { int n = in.smart(); for (int i = 0; i < n; i++) in.u16(); break; }
				case 162: in.p += 4; break;
				case 163: in.p += 4; break;
				case 170: case 171: in.smart(); break;
				case 173: in.p += 4; break;
				case 201 + 100: break;
				case 204: in.skip(27 * in.u8()); break;
				case 205: modelMorphs(in); break;
				case 249: extras(in); break;
				default: throw new IllegalStateException("loc opcode " + op);
			}
		}
	}

	/** Every animation any movement set refers to, filled by bas(). */
	static final Set<Integer> movement = new TreeSet<>();

	/** Movement animations: returns {idle, walk, run, turn1, turn2}. */
	static int[] bas(byte[] d)
	{
		In in = new In(d); int[] r = {-1, -1, -1, -1, -1};
		java.util.function.IntSupplier anim = () -> { int v = in.big(); if (v != 65535) movement.add(v); return v == 65535 ? -1 : v; };
		while (true)
		{
			int op = in.u8();
			if (op == 0) return r;
			if (op == 1) { r[0] = anim.getAsInt(); r[1] = anim.getAsInt(); }
			else if (op >= 2 && op <= 9 || op == 27 || op >= 38 && op <= 51) { int v = anim.getAsInt(); if (op == 6) r[2] = v; if (op == 38) r[3] = v; if (op == 39) r[4] = v; }
			else if (op == 26 || op == 54) in.p += 2;
			else if (op == 52) { for (int i = in.u8(); i > 0; i--) { int v = anim.getAsInt(); if (r[0] < 0) r[0] = v; in.u8(); } }
			else if (op == 53) { }
			else if (op == 28) { int n = in.u8(); in.p += n; }
			else if (op == 29 || op == 31 || op == 34 || op == 37) in.p += 1;
			else if (op == 30 || op == 32 || op == 33 || op == 35 || op == 36) in.p += 2;
			else if (op == 55) in.p += 3;
			else if (op == 56) in.p += 7;
			else throw new IllegalStateException("bas opcode " + op);
		}
	}

	/** Average colour per material from the single-file material table (build 736). */
	static Map<Integer, Integer> materials(byte[] d)
	{
		In in = new In(d); int n = in.u16() - 0;
		int[] has = new int[n]; for (int i = 0; i < n; i++) has[i] = in.u8();
		int[] sizes = {1, 1, 2, 1, 1, 1};
		for (int s : sizes) for (int i = 0; i < n; i++) if (has[i] != 0) in.p += s;
		Map<Integer, Integer> m = new TreeMap<>();
		for (int i = 0; i < n; i++) if (has[i] != 0) m.put(i, in.u16());
		return m;
	}
}
