import net.runelite.cache.definitions.*;
import net.runelite.cache.definitions.loaders.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;

/**
 * Writes the data for the Effects section (spot animations: projectiles, ground and area attacks, impacts).
 * Usage: java FxExtractor osrs|rs|rs-header <rawDir> <siteDataDir>
 * Output goes to <siteDataDir>/fx; textures.json must already be in <siteDataDir>. For the RuneScape caches it
 * also writes fx/priority.json and <siteDataDir>/movement.json, which classify.py reads.
 */
public class FxExtractor
{
	static Path raw, out;

	static class Fx
	{
		int id, model = -1, anim = -1, sx = 128, sy = 128, rot;
		List<Integer> recol = new ArrayList<>(), retex = new ArrayList<>();
	}

	static byte[] read(String p) throws IOException
	{
		Path f = raw.resolve(p);
		return Files.exists(f) ? Files.readAllBytes(f) : null;
	}

	static int[] ids(String dir)
	{
		File[] fs = raw.resolve(dir).toFile().listFiles();
		if (fs == null) return new int[0];
		return Arrays.stream(fs).mapToInt(f -> Integer.parseInt(f.getName().replace(".bin", ""))).sorted().toArray();
	}

	static Fx rsSpot(byte[] d)
	{
		RsDecode.In in = new RsDecode.In(d);
		Fx r = new Fx();
		while (true)
		{
			int op = in.u8();
			if (op == 0) return r;
			switch (op)
			{
				case 1: r.model = in.big(); break;
				case 2: r.anim = in.big(); if (r.anim == 65535) r.anim = -1; break;
				case 4: r.sx = in.u16(); break;
				case 5: r.sy = in.u16(); break;
				case 6: r.rot = in.u16(); break;
				case 7: case 8: in.u8(); break;
				case 9: case 10: case 11: case 12: case 13: case 46: break;
				case 14: in.u8(); break;
				case 15: case 44: case 45: in.u16(); break;
				case 16: in.i32(); break;
				case 40: RsDecode.pairs(in, r.recol); break;
				case 41: RsDecode.pairs(in, r.retex); break;
				default: throw new IllegalStateException("spot opcode " + op);
			}
		}
	}

	static List<Integer> pairs(short[] a, short[] b)
	{
		List<Integer> l = new ArrayList<>();
		if (a != null && b != null) for (int i = 0; i < a.length; i++) { l.add(a[i] & 0xFFFF); l.add(b[i] & 0xFFFF); }
		return l;
	}

	static String list(List<Integer> l) { return Extractor.arr(l.stream().mapToInt(Integer::intValue).toArray()); }

	static short[] shorts(List<Integer> pairs, int which)
	{
		short[] r = new short[pairs.size() / 2];
		for (int i = 0; i < r.length; i++) r[i] = (short) (int) pairs.get(i * 2 + which);
		return r;
	}

	public static void main(String[] args) throws Exception
	{
		boolean osrs = args[0].equals("osrs"), header = args[0].equals("rs-header");
		raw = Paths.get(args[1]);
		Path data = Paths.get(args[2]);
		out = data.resolve("fx");
		Files.createDirectories(out.resolve("m"));
		Files.createDirectories(out.resolve("fm"));

		// definitions
		List<Fx> fxs = new ArrayList<>();
		int bad = 0;
		if (osrs)
		{
			SpotAnimLoader sl = new SpotAnimLoader();
			for (int f : ids("2/13"))
			{
				SpotAnimDefinition s = sl.load(f, read("2/13/" + f + ".bin"));
				Fx x = new Fx();
				x.id = f; x.model = s.modelId; x.anim = s.animationId; x.sx = s.resizeX; x.sy = s.resizeY; x.rot = s.rotaton;
				x.recol = pairs(s.recolorToFind, s.recolorToReplace);
				x.retex = pairs(s.textureToFind, s.textureToReplace);
				fxs.add(x);
			}
		}
		else
		{
			for (int g : ids("21")) for (int f : ids("21/" + g))
			{
				try { Fx x = rsSpot(read("21/" + g + "/" + f + ".bin")); x.id = g * 256 + f; fxs.add(x); }
				catch (RuntimeException e) { bad++; }
			}
		}

		// skeletons and animations
		Map<Integer, FramemapDefinition> osrsBases = new HashMap<>();
		Map<Integer, RsDecode.Base> rsBases = new HashMap<>();
		if (osrs)
		{
			FramemapLoader l = new FramemapLoader();
			for (int g : ids("1")) { byte[] b = read("1/" + g + "/0.bin"); if (b != null) osrsBases.put(g, l.load(g, b)); }
		}
		else for (int g : ids("1")) rsBases.put(g, RsDecode.base(read("1/" + g + "/0.bin"), header));

		SequenceLoader seqLoader = new SequenceLoader();
		FrameLoader frameLoader = new FrameLoader();
		Map<Integer, byte[]> frames = new HashMap<>(); // encoded frame record, null if undecodable
		Map<Integer, Integer> frameBase = new HashMap<>();
		Map<Integer, TreeSet<Integer>> used = new TreeMap<>();
		Map<Integer, String> seqJson = new TreeMap<>();
		for (Fx x : fxs)
		{
			if (x.anim < 0 || seqJson.containsKey(x.anim)) continue;
			int[] ids, lengths;
			if (osrs)
			{
				byte[] b = read("2/12/" + x.anim + ".bin");
				if (b == null) continue;
				SequenceDefinition s = seqLoader.load(x.anim, b);
				if (s.animMayaID != -1 || s.frameIDs == null) continue;
				ids = s.frameIDs; lengths = s.frameLengths;
			}
			else
			{
				byte[] b = read("20/" + (x.anim >> 7) + "/" + (x.anim & 127) + ".bin");
				if (b == null) continue;
				RsDecode.Seq s = RsDecode.seq(b);
				if (s.frames == null) continue;
				ids = s.frames; lengths = s.lengths;
			}
			boolean any = false;
			for (int id : ids)
			{
				if (!frames.containsKey(id))
				{
					byte[] b = read("0/" + (id >>> 16) + "/" + (id & 0xFFFF) + ".bin");
					byte[] rec = null;
					if (b != null && b.length > 3) try
					{
						ByteArrayOutputStream bos = new ByteArrayOutputStream();
						DataOutputStream d = new DataOutputStream(bos);
						if (osrs)
						{
							int fm = (b[0] & 255) << 8 | (b[1] & 255);
							FrameDefinition f = frameLoader.load(osrsBases.get(fm), id & 0xFFFF, b);
							d.writeShort(id & 0xFFFF); d.writeShort(fm); d.writeShort(f.translatorCount);
							for (int i = 0; i < f.translatorCount; i++) { d.writeByte(f.indexFrameIds[i]); d.writeShort(f.translator_x[i]); d.writeShort(f.translator_y[i]); d.writeShort(f.translator_z[i]); }
							frameBase.put(id, fm);
							rec = bos.toByteArray();
						}
						else
						{
							RsDecode.Frame f = RsDecode.frame(b, rsBases);
							if (f != null)
							{
								d.writeShort(id & 0xFFFF); d.writeShort(f.fm); d.writeShort(f.n);
								for (int i = 0; i < f.n; i++) { d.writeShort(f.idx[i]); d.writeShort(f.x[i]); d.writeShort(f.y[i]); d.writeShort(f.z[i]); }
								frameBase.put(id, f.fm);
								rec = bos.toByteArray();
							}
						}
					}
					catch (Exception e) { rec = null; }
					frames.put(id, rec);
				}
				if (frames.get(id) != null) { used.computeIfAbsent(id >>> 16, k -> new TreeSet<>()).add(id & 0xFFFF); any = true; }
			}
			if (any) seqJson.put(x.anim, "[" + Extractor.arr(ids) + "," + Extractor.arr(lengths) + "]");
		}
		for (var e : used.entrySet())
		{
			ByteArrayOutputStream bos = new ByteArrayOutputStream();
			bos.write(e.getValue().size() >> 8); bos.write(e.getValue().size());
			for (int f : e.getValue()) bos.write(frames.get(e.getKey() << 16 | f));
			Extractor.gzWrite(out.resolve("fr/" + e.getKey() + ".bin"), bos.toByteArray());
		}
		for (int fm : new TreeSet<>(frameBase.values()))
		{
			int[] types; int[][] labels;
			if (osrs) { types = osrsBases.get(fm).types; labels = osrsBases.get(fm).frameMaps; }
			else { types = rsBases.get(fm).types; labels = rsBases.get(fm).labels; }
			StringBuilder s = new StringBuilder("{\"t\":").append(Extractor.arr(types)).append(",\"m\":[");
			for (int i = 0; i < types.length; i++) { if (i > 0) s.append(','); s.append(Extractor.arr(labels[i])); }
			Files.writeString(out.resolve("fm/" + fm + ".json"), s.append("]}"));
		}
		StringBuilder sj = new StringBuilder("{");
		for (var e : seqJson.entrySet()) { if (sj.length() > 1) sj.append(','); sj.append('"').append(e.getKey()).append("\":").append(e.getValue()); }
		Files.writeString(out.resolve("seq.json"), sj.append('}'));

		// models and the effect list: [id, model, anim, scaleXZ, scaleY, rotation, recolour, retexture, width, height, depth, lowest]
		ModelLoader modelLoader = new ModelLoader();
		Map<Integer, int[]> bounds = new HashMap<>(); // null = could not be loaded
		StringBuilder lj = new StringBuilder("[");
		int count = 0;
		// thumbnails: textured faces take a flat colour from textures.json
		Map<Integer, Short> texColor = new HashMap<>();
		var tm = java.util.regex.Pattern.compile("\"(\\d+)\":(\\d+)").matcher(Files.readString(data.resolve("textures.json")));
		while (tm.find()) texColor.put(Integer.parseInt(tm.group(1)), (short) Integer.parseInt(tm.group(2)));
		if (!osrs)
		{
			RsExtractor.mat = new HashMap<>();
			for (var e : texColor.entrySet()) RsExtractor.mat.put(e.getKey(), e.getValue() & 0xFFFF);
		}
		Renderer renderer = new Renderer();
		Extractor.Sheet sheet = new Extractor.Sheet(out.resolve("thumbs/fx"));
		Map<Integer, ModelDefinition> models = new HashMap<>();
		for (Fx x : fxs)
		{
			if (x.model < 0) continue;
			if (!bounds.containsKey(x.model))
			{
				int[] bb = null;
				byte[] b = read("7/" + x.model + "/0.bin");
				if (b != null) try
				{
					ModelDefinition m;
					byte[] enc;
					if (osrs) { m = modelLoader.load(x.model, b); enc = Extractor.encodeModel(m); }
					else { RsDecode.Model r = RsDecode.model(b, header); m = r.md; enc = RsExtractor.encode(r); }
					Extractor.gzWrite(out.resolve("m/" + x.model + ".bin"), enc);
					bb = new int[]{Integer.MAX_VALUE, Integer.MIN_VALUE, Integer.MAX_VALUE, Integer.MIN_VALUE, Integer.MAX_VALUE, Integer.MIN_VALUE};
					for (int i = 0; i < m.vertexCount; i++)
					{
						int[] v = {m.vertexX[i], m.vertexY[i], m.vertexZ[i]};
						for (int k = 0; k < 3; k++) { bb[k * 2] = Math.min(bb[k * 2], v[k]); bb[k * 2 + 1] = Math.max(bb[k * 2 + 1], v[k]); }
					}
					if (m.vertexCount == 0) bb = null;
					else models.put(x.model, m);
				}
				catch (Exception e) { bb = null; }
				bounds.put(x.model, bb);
			}
			int[] bb = bounds.get(x.model);
			if (bb == null) continue;
			ModelDefinition m = models.get(x.model);
			if (osrs)
			{
				short[] rf = shorts(x.recol, 0), rt = shorts(x.recol, 1), tf = shorts(x.retex, 0), tt = shorts(x.retex, 1);
				sheet.add(renderer.render(new ModelDefinition[]{m}, rf, rt, tf, tt, x.sx, x.sy, x.sx, texColor));
			}
			else sheet.add(renderer.render(new ModelDefinition[]{RsExtractor.baked(m, x.recol, x.retex)}, null, null, null, null, x.sx, x.sy, x.sx, new HashMap<>()));
			if (count++ > 0) lj.append(",\n");
			// height is measured upwards; model space has up as negative y
			lj.append('[').append(x.id).append(',').append(x.model).append(',').append(seqJson.containsKey(x.anim) ? x.anim : -1).append(',')
				.append(x.sx).append(',').append(x.sy).append(',').append(x.rot).append(',').append(list(x.recol)).append(',').append(list(x.retex)).append(',')
				.append((bb[1] - bb[0]) * x.sx / 128).append(',').append((bb[3] - bb[2]) * x.sy / 128).append(',').append((bb[5] - bb[4]) * x.sx / 128).append(',')
				.append(-bb[3] * x.sy / 128).append(']');
		}
		sheet.finish();
		Files.writeString(out.resolve("fx.json"), lj.append(']'));

		if (!osrs)
		{
			StringBuilder pj = new StringBuilder("{");
			for (int g : ids("20")) for (int f : ids("20/" + g))
			{
				int pr = RsDecode.seq(read("20/" + g + "/" + f + ".bin")).priority;
				if (pr >= 0) pj.append(pj.length() > 1 ? "," : "").append('"').append(g * 128 + f).append("\":").append(pr);
			}
			Files.writeString(out.resolve("priority.json"), pj.append('}'));
			for (int f : ids("2/32")) RsDecode.bas(read("2/32/" + f + ".bin"));
			Files.writeString(data.resolve("movement.json"), Extractor.arr(RsDecode.movement.stream().mapToInt(Integer::intValue).toArray()));
		}
		System.out.println("effects " + count + " undecodable " + bad + " animations " + seqJson.size());
	}
}
