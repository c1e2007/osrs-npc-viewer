import net.runelite.cache.definitions.ModelDefinition;
import java.nio.file.*;
import java.util.*;

/**
 * For caches whose configs are decoded elsewhere: reads items.txt
 * (kind|models|recolor|retexture|sx|sy|sz per line), writes every model used
 * as m/<id>.bin and renders thumbnail sheets per kind, in file order.
 * Usage: java ModelsAndThumbs <rawDir> <outDir> <items.txt>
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

	public static void main(String[] args) throws Exception
	{
		Extractor.raw = Paths.get(args[0]);
		Path out = Paths.get(args[1]);
		List<String> lines = Files.readAllLines(Paths.get(args[2]));
		Set<Integer> models = new TreeSet<>();
		for (String l : lines) for (int m : ints(l.split("\\|", -1)[1])) models.add(m);
		int ok = 0, bad = 0;
		for (int id : models)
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
