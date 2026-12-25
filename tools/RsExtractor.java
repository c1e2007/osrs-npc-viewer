import net.runelite.cache.definitions.ModelDefinition;
import java.io.*;
import java.nio.file.*;
import java.util.*;

/**
 * Writes the static site data for a 2012-2013 RuneScape cache.
 * Usage: java RsExtractor <rawDir> <outDir> <materialRawDir> [--header]
 * --header selects the newer (2013) model and skeleton layout. Materials always come from a 2012 cache,
 * the last one here that stores them as a single table.
 */
public class RsExtractor
{
	static Path raw, out;
	static boolean header;
	static Map<Integer, Integer> mat;
	static Map<Integer, RsDecode.Model> models = new HashMap<>();

	static int[] ids(String dir)
	{
		File[] fs = raw.resolve(dir).toFile().listFiles();
		if (fs == null) return new int[0];
		return Arrays.stream(fs).mapToInt(f -> Integer.parseInt(f.getName().replace(".bin", ""))).sorted().toArray();
	}

	static byte[] read(String p) throws IOException
	{
		Path f = raw.resolve(p);
		return Files.exists(f) ? Files.readAllBytes(f) : null;
	}

	static RsDecode.Model model(int id)
	{
		return models.computeIfAbsent(id, k -> {
			try
			{
				byte[] b = read("7/" + k + "/0.bin");
				return b == null ? null : RsDecode.model(b, header);
			}
			catch (Exception e) { return null; }
		});
	}

	static byte[] encode(RsDecode.Model r) throws IOException
	{
		ModelDefinition m = r.md;
		ByteArrayOutputStream bos = new ByteArrayOutputStream();
		DataOutputStream d = new DataOutputStream(bos);
		int vc = m.vertexCount, fc = m.faceCount;
		boolean bigV = false;
		for (int i = 0; i < vc; i++)
			if (Math.abs(m.vertexX[i]) > 32000 || Math.abs(m.vertexY[i]) > 32000 || Math.abs(m.vertexZ[i]) > 32000) bigV = true;
		int flags = (m.faceTransparencies != null ? 1 : 0) | (m.faceTextures != null ? 2 : 0) | (m.faceRenderTypes != null ? 4 : 0)
			| (r.vlabel != null ? 8 : 0) | (r.flabel != null ? 16 : 0) | (bigV ? 32 : 0);
		d.writeInt(0x4F4D3032); // "OM02": like OM01 but with 16-bit labels
		d.writeInt(vc);
		d.writeInt(fc);
		d.writeByte(flags);
		d.writeByte(0);
		for (int i = 0; i < vc; i++)
		{
			if (bigV) { d.writeInt(m.vertexX[i]); d.writeInt(m.vertexY[i]); d.writeInt(m.vertexZ[i]); }
			else { d.writeShort(m.vertexX[i]); d.writeShort(m.vertexY[i]); d.writeShort(m.vertexZ[i]); }
		}
		boolean bigI = vc > 65535;
		for (int i = 0; i < fc; i++)
		{
			if (bigI) { d.writeInt(m.faceIndices1[i]); d.writeInt(m.faceIndices2[i]); d.writeInt(m.faceIndices3[i]); }
			else { d.writeShort(m.faceIndices1[i]); d.writeShort(m.faceIndices2[i]); d.writeShort(m.faceIndices3[i]); }
		}
		for (int i = 0; i < fc; i++) d.writeShort(m.faceColors[i]);
		if ((flags & 1) != 0) d.write(m.faceTransparencies, 0, fc);
		if ((flags & 2) != 0) for (int i = 0; i < fc; i++) d.writeShort(m.faceTextures[i]);
		if ((flags & 4) != 0) d.write(m.faceRenderTypes, 0, fc);
		if ((flags & 8) != 0) for (int i = 0; i < vc; i++) d.writeShort(r.vlabel[i]);
		if ((flags & 16) != 0) for (int i = 0; i < fc; i++) d.writeShort(r.flabel[i]);
		return bos.toByteArray();
	}

	/** Copy of a model with recolours and material colours baked in, for the thumbnail renderer. */
	static ModelDefinition baked(ModelDefinition m, List<Integer> recol, List<Integer> retex)
	{
		ModelDefinition c = new ModelDefinition();
		c.vertexCount = m.vertexCount; c.faceCount = m.faceCount;
		c.vertexX = m.vertexX; c.vertexY = m.vertexY; c.vertexZ = m.vertexZ;
		c.faceIndices1 = m.faceIndices1; c.faceIndices2 = m.faceIndices2; c.faceIndices3 = m.faceIndices3;
		c.faceTransparencies = m.faceTransparencies; c.faceRenderTypes = m.faceRenderTypes;
		c.faceColors = m.faceColors.clone();
		for (int i = 0; i < c.faceCount; i++)
		{
			int col = c.faceColors[i] & 0xFFFF;
			for (int k = 0; k < recol.size(); k += 2) if (recol.get(k) == col) { col = recol.get(k + 1); break; }
			int t = m.faceTextures != null ? m.faceTextures[i] : -1;
			if (t != -1)
			{
				for (int k = 0; k < retex.size(); k += 2) if (retex.get(k) == t) { t = retex.get(k + 1); break; }
				if (col == 127 && mat.containsKey(t)) col = mat.get(t);
			}
			c.faceColors[i] = (short) col;
		}
		return c;
	}

	static void thumb(Extractor.Sheet sheet, Renderer r, RsDecode.Def d) throws IOException
	{
		List<ModelDefinition> parts = new ArrayList<>();
		for (int id : d.models) { RsDecode.Model m = model(id); if (m != null) parts.add(baked(m.md, d.recol, d.retex)); }
		sheet.add(r.render(parts.toArray(new ModelDefinition[0]), null, null, null, null, d.sx, d.sy, d.sz, new HashMap<>()));
	}

	static int[] ints(List<Integer> l) { return l.stream().mapToInt(Integer::intValue).toArray(); }

	public static void main(String[] args) throws Exception
	{
		raw = Paths.get(args[0]);
		out = Paths.get(args[1]);
		header = args.length > 3 && args[3].equals("--header");
		Files.createDirectories(out);
		mat = RsDecode.materials(Files.readAllBytes(Paths.get(args[2], "26/0/0.bin")));

		Map<Integer, RsDecode.Base> bases = new HashMap<>();
		for (int g : ids("1")) bases.put(g, RsDecode.base(read("1/" + g + "/0.bin"), header));

		// animations: keep those with at least one decodable frame, and only the frames they use
		Map<Integer, RsDecode.Seq> seqs = new TreeMap<>();
		for (int g : ids("20")) for (int f : ids("20/" + g))
		{
			RsDecode.Seq s = RsDecode.seq(read("20/" + g + "/" + f + ".bin"));
			if (s.frames != null && s.frames.length > 0) seqs.put(g * 128 + f, s);
		}
		Map<Integer, RsDecode.Frame> frames = new HashMap<>();
		Map<Integer, TreeSet<Integer>> used = new TreeMap<>();
		Map<Integer, Integer> seqFm = new TreeMap<>();
		for (var e : seqs.entrySet())
			for (int id : e.getValue().frames)
			{
				if (!frames.containsKey(id))
				{
					byte[] b = read("0/" + (id >>> 16) + "/" + (id & 0xFFFF) + ".bin");
					RsDecode.Frame fr = null;
					if (b != null && b.length > 3) try { fr = RsDecode.frame(b, bases); } catch (Exception x) { }
					frames.put(id, fr);
				}
				RsDecode.Frame fr = frames.get(id);
				if (fr == null) continue;
				used.computeIfAbsent(id >>> 16, k -> new TreeSet<>()).add(id & 0xFFFF);
				seqFm.putIfAbsent(e.getKey(), fr.fm);
			}
		Set<Integer> usedFm = new TreeSet<>(seqFm.values());
		for (var e : used.entrySet())
		{
			ByteArrayOutputStream bos = new ByteArrayOutputStream();
			DataOutputStream d = new DataOutputStream(bos);
			d.writeShort(e.getValue().size());
			for (int f : e.getValue())
			{
				RsDecode.Frame fr = frames.get(e.getKey() << 16 | f);
				usedFm.add(fr.fm);
				d.writeShort(f); d.writeShort(fr.fm); d.writeShort(fr.n);
				for (int i = 0; i < fr.n; i++) { d.writeShort(fr.idx[i]); d.writeShort(fr.x[i]); d.writeShort(fr.y[i]); d.writeShort(fr.z[i]); }
			}
			Extractor.gzWrite(out.resolve("fr/" + e.getKey() + ".bin"), bos.toByteArray());
		}
		Files.createDirectories(out.resolve("fm"));
		for (int id : usedFm)
		{
			RsDecode.Base b = bases.get(id);
			StringBuilder s = new StringBuilder("{\"t\":").append(Extractor.arr(b.types)).append(",\"m\":[");
			for (int i = 0; i < b.types.length; i++) { if (i > 0) s.append(','); s.append(Extractor.arr(b.labels[i])); }
			Files.writeString(out.resolve("fm/" + id + ".json"), s.append("]}"));
		}
		Map<Integer, List<Integer>> byFm = new TreeMap<>();
		for (var e : seqFm.entrySet()) byFm.computeIfAbsent(e.getValue(), k -> new ArrayList<>()).add(e.getKey());
		Files.createDirectories(out.resolve("anims"));
		for (var e : byFm.entrySet())
		{
			StringBuilder b = new StringBuilder("{");
			for (int sid : e.getValue())
			{
				RsDecode.Seq s = seqs.get(sid);
				if (b.length() > 1) b.append(',');
				b.append('"').append(sid).append("\":[").append(Extractor.arr(s.frames)).append(',').append(Extractor.arr(s.lengths)).append(',').append(s.step).append(']');
			}
			Files.writeString(out.resolve("anims/" + e.getKey() + ".json"), b.append('}'));
		}
		System.out.println("seqs " + seqFm.size() + " skeletons " + usedFm.size() + " frame files " + used.size());

		Map<Integer, int[]> bas = new HashMap<>();
		for (int f : ids("2/32")) bas.put(f, RsDecode.bas(read("2/32/" + f + ".bin")));

		Set<Integer> usedModels = new TreeSet<>();
		Renderer r = new Renderer();
		for (String kind : new String[]{"npc", "loc"})
		{
			boolean npc = kind.equals("npc");
			String idx = npc ? "18" : "16";
			int per = npc ? 128 : 256, n = 0, failed = 0;
			StringBuilder j = new StringBuilder("[");
			Extractor.Sheet sheet = new Extractor.Sheet(out.resolve("thumbs/" + kind));
			for (int g : ids(idx))
			{
				models.clear();
				for (int f : ids(idx + "/" + g))
				{
					int id = g * per + f;
					RsDecode.Def d;
					try { byte[] b = read(idx + "/" + g + "/" + f + ".bin"); d = npc ? RsDecode.npc(b) : RsDecode.loc(b); }
					catch (Exception x) { failed++; continue; }
					String name = Extractor.cleanName(d.name);
					if (name.isEmpty() || name.equalsIgnoreCase("null") || d.models == null) continue;
					d.models = Arrays.stream(d.models).filter(m -> m >= 0 && model(m) != null).toArray();
					if (d.models.length == 0) continue;
					for (int m : d.models) usedModels.add(m);
					int[] a = {-1, -1, -1, -1, -1};
					if (npc && bas.containsKey(d.bas)) a = bas.get(d.bas);
					int[] anims = npc ? new int[]{a[0], a[1], a[2], -1, -1, -1, a[3], a[4], -1} : new int[]{d.anim};
					int fm = -1;
					for (int s : anims) if (s >= 0 && seqFm.containsKey(s)) { fm = seqFm.get(s); break; }
					if (n > 0) j.append(",\n");
					j.append('[').append(id).append(',').append(Extractor.js(name)).append(',');
					if (npc)
						j.append(d.combat).append(',').append(d.size).append(',').append(Extractor.arr(d.models)).append(',')
							.append(Extractor.arr(ints(d.recol))).append(',').append(Extractor.arr(ints(d.retex))).append(',')
							.append(d.sx).append(',').append(d.sy).append(',').append(Extractor.arr(anims)).append(',')
							.append(fm).append(',').append(d.ambient).append(',').append(d.contrast).append(']');
					else
						j.append(d.size).append(',').append(d.sizeY).append(',').append(Extractor.arr(d.models)).append(',')
							.append(Extractor.arr(ints(d.recol))).append(',').append(Extractor.arr(ints(d.retex))).append(',')
							.append(d.sx).append(',').append(d.sy).append(',').append(d.sz).append(',')
							.append(d.anim).append(',').append(fm).append(',').append(d.ambient).append(',').append(d.contrast).append(']');
					thumb(sheet, r, d);
					n++;
				}
			}
			sheet.finish();
			Files.writeString(out.resolve(kind + "s.json"), j.append(']'));
			System.out.println(kind + "s " + n + " undecodable " + failed);
		}

		long bytes = 0; int ok = 0;
		for (int id : usedModels)
		{
			byte[] enc = encode(RsDecode.model(read("7/" + id + "/0.bin"), header));
			Extractor.gzWrite(out.resolve("m/" + id + ".bin"), enc);
			ok++;
		}
		StringBuilder tj = new StringBuilder("{");
		for (var e : mat.entrySet()) { if (tj.length() > 1) tj.append(','); tj.append('"').append(e.getKey()).append("\":").append(e.getValue()); }
		Files.writeString(out.resolve("textures.json"), tj.append('}'));
		System.out.println("models " + ok);
	}
}
