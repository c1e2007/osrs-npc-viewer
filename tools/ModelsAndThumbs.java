import net.runelite.cache.definitions.ModelDefinition;
import java.nio.file.*;
import java.util.*;

/**
 * For caches whose configs are decoded elsewhere: reads items.txt
 * (kind|models|recolor|retexture|sx|sy|sz per line), writes every model used
 * as m/<id>.bin and renders thumbnail sheets per kind, in file order.
 * Usage: java ModelsAndThumbs <rawDir> <outDir> <items.txt> [om01]
 * With "om01", the model files in <outDir>/m were already written (by another
 * decoder) and are read back for the thumbnails.
 */
public class ModelsAndThumbs
{
	static int[] ints(String s)
	{
		if (s.isEmpty()) return new int[0];
		return Arrays.stream(s.split(",")).mapToInt(Integer::parseInt).toArray();
	}

	static short[][] pairs(String s)
	{
		int[] a = ints(s);
		short[] f = new short[a.length / 2], r = new short[a.length / 2];
		for (int i = 0; i < f.length; i++) { f[i] = (short) a[2 * i]; r[i] = (short) a[2 * i + 1]; }
		return new short[][]{f, r};
	}

	static ModelDefinition readOm01(Path p)
	{
		try (java.io.DataInputStream d = new java.io.DataInputStream(new java.io.BufferedInputStream(new java.util.zip.GZIPInputStream(Files.newInputStream(p)))))
		{
			if (d.readInt() != 0x4F4D3031) return null;
			ModelDefinition m = new ModelDefinition();
			int vc = d.readInt(), fc = d.readInt(), flags = d.readUnsignedByte();
			m.priority = d.readByte();
			m.vertexCount = vc; m.faceCount = fc;
			m.vertexX = new int[vc]; m.vertexY = new int[vc]; m.vertexZ = new int[vc];
			boolean big = (flags & 32) != 0;
			for (int i = 0; i < vc; i++)
			{
				m.vertexX[i] = big ? d.readInt() : d.readShort();
				m.vertexY[i] = big ? d.readInt() : d.readShort();
				m.vertexZ[i] = big ? d.readInt() : d.readShort();
			}
			m.faceIndices1 = new int[fc]; m.faceIndices2 = new int[fc]; m.faceIndices3 = new int[fc];
			for (int i = 0; i < fc; i++)
			{
				if (vc > 65535) { m.faceIndices1[i] = d.readInt(); m.faceIndices2[i] = d.readInt(); m.faceIndices3[i] = d.readInt(); }
				else { m.faceIndices1[i] = d.readUnsignedShort(); m.faceIndices2[i] = d.readUnsignedShort(); m.faceIndices3[i] = d.readUnsignedShort(); }
			}
			m.faceColors = new short[fc];
			for (int i = 0; i < fc; i++) m.faceColors[i] = d.readShort();
			if ((flags & 1) != 0) { m.faceTransparencies = new byte[fc]; d.readFully(m.faceTransparencies); }
			if ((flags & 2) != 0) { m.faceTextures = new short[fc]; for (int i = 0; i < fc; i++) m.faceTextures[i] = d.readShort(); }
			if ((flags & 4) != 0) { m.faceRenderTypes = new byte[fc]; d.readFully(m.faceRenderTypes); }
			return m;
		}
		catch (Exception e)
		{
			return null;
		}
	}

	public static void main(String[] args) throws Exception
	{
		Extractor.raw = Paths.get(args[0]);
		Path out = Paths.get(args[1]);
		List<String> lines = Files.readAllLines(Paths.get(args[2]));
		boolean om01 = args.length > 3 && args[3].equals("om01");
		if (om01) Extractor.modelSource = id -> readOm01(out.resolve("m/" + id + ".bin"));
		Set<Integer> models = new TreeSet<>();
		for (String l : lines) for (int m : ints(l.split("\\|", -1)[1])) models.add(m);
		int ok = 0, bad = 0;
		if (!om01) for (int id : models)
		{
			byte[] b = Extractor.read(7, id, 0);
			if (b == null) { bad++; continue; }
			try
			{
				ModelDefinition md = Extractor.modelLoader.load(id, b);
				Extractor.gzWrite(out.resolve("m/" + id + ".bin"), Extractor.encodeModel(md));
				ok++;
			}
			catch (Exception e) { bad++; }
		}
		System.out.println("models ok " + ok + " bad " + bad);
		Renderer r = new Renderer();
		Map<String, Extractor.Sheet> sheets = new HashMap<>();
		Map<Integer, Short> noTex = new HashMap<>();
		for (String l : lines)
		{
			String[] p = l.split("\\|", -1);
			Extractor.Sheet sh = sheets.get(p[0]);
			if (sh == null) { sh = new Extractor.Sheet(out.resolve("thumbs/" + p[0])); sheets.put(p[0], sh); }
			short[][] rc = pairs(p[2]), rt = pairs(p[3]);
			ModelDefinition[] parts = Extractor.loadParts(ints(p[1]));
			sh.add(r.render(parts, rc[0], rc[1], rt[0], rt[1], Integer.parseInt(p[4]), Integer.parseInt(p[5]), Integer.parseInt(p[6]), noTex));
		}
		for (Extractor.Sheet sh : sheets.values()) sh.finish();
		System.out.println("done");
	}
}
