import net.runelite.cache.definitions.*;
import net.runelite.cache.definitions.loaders.*;
import net.runelite.cache.models.JagexColor;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.GZIPOutputStream;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;

/**
 * Reads raw cache files (raw/idx/archive/file.bin) and writes the static site data.
 * Usage: java Extractor <rawDir> <outDataDir>
 */
public class Extractor
{
	static Path raw, out;
	static Map<Integer, FramemapDefinition> framemaps = new HashMap<>();
	static Map<Integer, Integer> frameArchiveFm = new HashMap<>(); // frame archive -> framemap
	static Map<Integer, SequenceDefinition> seqs = new TreeMap<>();
	static Map<Integer, Integer> seqFm = new HashMap<>();
	static Map<Integer, Short> textureColor = new HashMap<>();
	static Map<Integer, ModelDefinition> modelCache = new HashMap<>();
	static ModelLoader modelLoader = new ModelLoader();

	public static byte[] read(int idx, int arch, int file) throws IOException
	{
		Path p = raw.resolve(idx + "/" + arch + "/" + file + ".bin");
		return Files.exists(p) ? Files.readAllBytes(p) : null;
	}

	static int[] files(int idx, int arch)
	{
		File[] fs = raw.resolve(idx + "/" + arch).toFile().listFiles();
		if (fs == null) return new int[0];
		return Arrays.stream(fs).mapToInt(f -> Integer.parseInt(f.getName().replace(".bin", ""))).sorted().toArray();
	}

	static int[] archives(int idx)
	{
		File[] fs = raw.resolve("" + idx).toFile().listFiles();
		return Arrays.stream(fs).mapToInt(f -> Integer.parseInt(f.getName())).sorted().toArray();
	}

	static void gzWrite(Path p, byte[] data) throws IOException
	{
		Files.createDirectories(p.getParent());
		try (OutputStream os = new GZIPOutputStream(new FileOutputStream(p.toFile())))
		{
			os.write(data);
		}
	}

	static String js(String s)
	{
		StringBuilder b = new StringBuilder("\"");
		for (char c : s.toCharArray())
		{
			if (c == '"' || c == '\\') b.append('\\').append(c);
			else if (c < 32) b.append(String.format("\\u%04x", (int) c));
			else b.append(c);
		}
		return b.append('"').toString();
	}

	static String arr(int[] a)
	{
		if (a == null) return "[]";
		StringBuilder b = new StringBuilder("[");
		for (int i = 0; i < a.length; i++) { if (i > 0) b.append(','); b.append(a[i]); }
		return b.append(']').toString();
	}

	static String pairs(short[] f, short[] r)
	{
		if (f == null || r == null) return "[]";
		StringBuilder b = new StringBuilder("[");
		for (int i = 0; i < f.length; i++) { if (i > 0) b.append(','); b.append(f[i] & 0xFFFF).append(',').append(r[i] & 0xFFFF); }
		return b.append(']').toString();
	}

	static String cleanName(String n)
	{
		return n.replaceAll("<[^>]*>", "").trim();
	}

	public static void main(String[] args) throws Exception
	{
		raw = Paths.get(args[0]);
		out = Paths.get(args[1]);
		Files.createDirectories(out);

		// textures (index 9, archive 0)
		TextureLoader tl = new TextureLoader();
		for (int f : files(9, 0))
		{
			TextureDefinition t = tl.load(f, read(9, 0, f));
			textureColor.put(f, (short) t.missingColor);
		}

		// framemaps (index 1)
		FramemapLoader fml = new FramemapLoader();
		StringBuilder fmJson = new StringBuilder("{");
		for (int a : archives(1))
		{
			byte[] b = read(1, a, 0);
			if (b == null) continue;
			FramemapDefinition fm = fml.load(a, b);
			framemaps.put(a, fm);
		}
		System.out.println("framemaps " + framemaps.size());

		// frames (index 0): binary per archive
		FrameLoader fl = new FrameLoader();
		int frameArchives = 0;
		for (int a : archives(0))
		{
			ByteArrayOutputStream bos = new ByteArrayOutputStream();
			DataOutputStream dos = new DataOutputStream(bos);
			int[] fs = files(0, a);
			int written = 0;
			ByteArrayOutputStream body = new ByteArrayOutputStream();
			DataOutputStream bd = new DataOutputStream(body);
			for (int f : fs)
			{
				byte[] b = read(0, a, f);
				if (b == null || b.length < 3) continue;
				int fmId = ((b[0] & 0xFF) << 8) | (b[1] & 0xFF);
				FramemapDefinition fm = framemaps.get(fmId);
				if (fm == null) continue;
				FrameDefinition fd;
				try { fd = fl.load(fm, f, b); } catch (Exception e) { continue; }
				frameArchiveFm.putIfAbsent(a, fmId);
				bd.writeShort(f);
				bd.writeShort(fmId);
				bd.writeShort(fd.translatorCount);
				for (int i = 0; i < fd.translatorCount; i++)
				{
					bd.writeByte(fd.indexFrameIds[i]);
					bd.writeShort(fd.translator_x[i]);
					bd.writeShort(fd.translator_y[i]);
					bd.writeShort(fd.translator_z[i]);
				}
				written++;
			}
			if (written == 0) continue;
			dos.writeShort(written);
			dos.write(body.toByteArray());
			gzWrite(out.resolve("fr/" + a + ".bin"), bos.toByteArray());
			frameArchives++;
		}
		System.out.println("frame archives " + frameArchives);

		// framemaps json per id (only used ones)
		for (FramemapDefinition fm : framemaps.values())
		{
			StringBuilder b = new StringBuilder("{\"t\":").append(arr(fm.types)).append(",\"m\":[");
			for (int i = 0; i < fm.length; i++) { if (i > 0) b.append(','); b.append(arr(fm.frameMaps[i])); }
			b.append("]}");
			Path p = out.resolve("fm/" + fm.id + ".json");
			Files.createDirectories(p.getParent());
			Files.writeString(p, b);
		}

		// sequences
		SequenceLoader sl = new SequenceLoader();
		int skeletal = 0;
		for (int f : files(2, 12))
		{
			SequenceDefinition s;
			try { s = sl.load(f, read(2, 12, f)); } catch (Exception e) { System.err.println("seq " + f + " " + e); continue; }
			seqs.put(f, s);
			if (s.animMayaID != -1) { skeletal++; continue; }
			if (s.frameIDs == null || s.frameIDs.length == 0) continue;
			Integer fm = frameArchiveFm.get(s.frameIDs[0] >>> 16);
			if (fm != null) seqFm.put(f, fm);
		}
		System.out.println("seqs " + seqs.size() + " classic-with-fm " + seqFm.size() + " skeletal " + skeletal);

		// per-framemap animation lists
		Map<Integer, List<Integer>> byFm = new TreeMap<>();
		for (Map.Entry<Integer, Integer> e : seqFm.entrySet()) byFm.computeIfAbsent(e.getValue(), k -> new ArrayList<>()).add(e.getKey());
		for (Map.Entry<Integer, List<Integer>> e : byFm.entrySet())
		{
			StringBuilder b = new StringBuilder("{");
			boolean first = true;
			for (int sid : e.getValue())
			{
				SequenceDefinition s = seqs.get(sid);
				if (!first) b.append(',');
				first = false;
				b.append('"').append(sid).append("\":[").append(arr(s.frameIDs)).append(',').append(arr(s.frameLengths)).append(',').append(s.frameStep).append(']');
			}
			b.append('}');
			Files.createDirectories(out.resolve("anims"));
			Files.writeString(out.resolve("anims/" + e.getKey() + ".json"), b);
		}

		Set<Integer> usedModels = new TreeSet<>();

		// NPCs
		NpcLoader nl = new NpcLoader();
		List<NpcDefinition> npcs = new ArrayList<>();
		int npcErr = 0;
		for (int f : files(2, 9))
		{
			NpcDefinition n;
			try { n = nl.load(f, read(2, 9, f)); } catch (Exception e) { npcErr++; continue; }
			String name = cleanName(n.name == null ? "" : n.name);
			if (name.isEmpty() || name.equalsIgnoreCase("null") || n.models == null || n.models.length == 0) continue;
			n.name = name;
			npcs.add(n);
			for (int m : n.models) usedModels.add(m);
		}
		System.out.println("npcs " + npcs.size() + " errors " + npcErr);

		// Objects (locs)
		ObjectLoader ol = new ObjectLoader();
		List<ObjectDefinition> locs = new ArrayList<>();
		List<int[]> locModels = new ArrayList<>();
		int locErr = 0;
		for (int f : files(2, 6))
		{
			ObjectDefinition o;
			try { o = ol.load(f, read(2, 6, f)); } catch (Exception e) { locErr++; continue; }
			String name = cleanName(o.getName() == null ? "" : o.getName());
			if (name.isEmpty() || name.equalsIgnoreCase("null") || o.getObjectModels() == null || o.getObjectModels().length == 0) continue;
			int[] ms;
			if (o.getObjectTypes() == null) ms = o.getObjectModels();
			else
			{
				int pick = 0;
				for (int i = 0; i < o.getObjectTypes().length; i++) if (o.getObjectTypes()[i] == 10) { pick = i; break; }
				ms = new int[]{o.getObjectModels()[pick]};
			}
			o.setName(name);
			locs.add(o);
			locModels.add(ms);
			for (int m : ms) usedModels.add(m);
		}
		System.out.println("locs " + locs.size() + " errors " + locErr);

		// models
		int mErr = 0, mOk = 0;
		long mBytes = 0;
		Set<Integer> badModels = new HashSet<>();
		for (int id : usedModels)
		{
			byte[] b = read(7, id, 0);
			if (b == null) { badModels.add(id); continue; }
			ModelDefinition md;
			try { md = modelLoader.load(id, b); } catch (Exception e) { mErr++; badModels.add(id); continue; }
			byte[] enc = encodeModel(md);
			mBytes += enc.length;
			gzWrite(out.resolve("m/" + id + ".bin"), enc);
			mOk++;
		}
		System.out.println("models ok " + mOk + " err " + mErr + " rawBytes " + mBytes);

		// textures json
		StringBuilder tj = new StringBuilder("{");
		boolean tf = true;
		for (Map.Entry<Integer, Short> e : textureColor.entrySet()) { if (!tf) tj.append(','); tf = false; tj.append('"').append(e.getKey()).append("\":").append(e.getValue() & 0xFFFF); }
		Files.writeString(out.resolve("textures.json"), tj.append('}'));

		// catalogs + thumbnails
		boolean thumbs = args.length < 3 || !args[2].equals("nothumbs");
		Renderer r = new Renderer();
		StringBuilder nj = new StringBuilder("[");
		List<int[]> sheetIdx = new ArrayList<>();
		int idx = 0;
		Sheet sheet = new Sheet(out.resolve("thumbs/npc"));
		for (NpcDefinition n : npcs)
		{
			int fm = fmFor(n.standingAnimation, n.walkingAnimation, n.runAnimation, n.idleRotateLeftAnimation);
			if (idx > 0) nj.append(",\n");
			nj.append('[').append(n.id).append(',').append(js(n.name)).append(',').append(n.combatLevel).append(',').append(n.size).append(',')
				.append(arr(n.models)).append(',').append(pairs(n.recolorToFind, n.recolorToReplace)).append(',').append(pairs(n.retextureToFind, n.retextureToReplace)).append(',')
				.append(n.widthScale).append(',').append(n.heightScale).append(',')
				.append(arr(new int[]{n.standingAnimation, n.walkingAnimation, n.runAnimation, n.rotate180Animation, n.rotateLeftAnimation, n.rotateRightAnimation, n.idleRotateLeftAnimation, n.idleRotateRightAnimation, n.crawlAnimation})).append(',')
				.append(fm).append(',').append(n.ambient).append(',').append(n.contrast).append(']');
			ModelDefinition[] parts = thumbs ? loadParts(n.models) : null;
			if (!thumbs) { idx++; continue; }
			int[] img = r.render(parts, n.recolorToFind, n.recolorToReplace, n.retextureToFind, n.retextureToReplace, n.widthScale, n.heightScale, n.widthScale, textureColor);
			sheet.add(img);
			idx++;
		}
		sheet.finish();
		Files.writeString(out.resolve("npcs.json"), nj.append(']'));

		StringBuilder lj = new StringBuilder("[");
		sheet = new Sheet(out.resolve("thumbs/loc"));
		for (int i = 0; i < locs.size(); i++)
		{
			ObjectDefinition o = locs.get(i);
			int[] ms = locModels.get(i);
			int fm = fmFor(o.getAnimationID());
			if (i > 0) lj.append(",\n");
			lj.append('[').append(o.getId()).append(',').append(js(o.getName())).append(',').append(o.getSizeX()).append(',').append(o.getSizeY()).append(',')
				.append(arr(ms)).append(',').append(pairs(o.getRecolorToFind(), o.getRecolorToReplace())).append(',').append(pairs(o.getRetextureToFind(), o.getTextureToReplace())).append(',')
				.append(o.getModelSizeX()).append(',').append(o.getModelSizeHeight()).append(',').append(o.getModelSizeY()).append(',')
				.append(o.getAnimationID()).append(',').append(fm).append(',').append(o.getAmbient()).append(',').append(o.getContrast()).append(']');
			if (!thumbs) continue;
			ModelDefinition[] parts = loadParts(ms);
			int[] img = r.render(parts, o.getRecolorToFind(), o.getRecolorToReplace(), o.getRetextureToFind(), o.getTextureToReplace(), o.getModelSizeX(), o.getModelSizeHeight(), o.getModelSizeY(), textureColor);
			sheet.add(img);
		}
		sheet.finish();
		Files.writeString(out.resolve("locs.json"), lj.append(']'));
		System.out.println("done");
	}

	public interface ModelSource { ModelDefinition get(int id); }
	public static ModelSource modelSource = null;

	static ModelDefinition[] loadParts(int[] ids) throws IOException
	{
		List<ModelDefinition> l = new ArrayList<>();
		for (int id : ids)
		{
			if (modelSource != null) { ModelDefinition m = modelSource.get(id); if (m != null) l.add(m); continue; }
			byte[] b = read(7, id, 0);
			if (b == null) continue;
			try { l.add(modelLoader.load(id, b)); } catch (Exception e) { }
		}
		return l.toArray(new ModelDefinition[0]);
	}

	static int fmFor(int... anims)
	{
		for (int a : anims)
		{
			if (a < 0) continue;
			Integer fm = seqFm.get(a);
			if (fm != null) return fm;
		}
		return -1;
	}

	/** Compact model format, big-endian. */
	static byte[] encodeModel(ModelDefinition m) throws IOException
	{
		ByteArrayOutputStream bos = new ByteArrayOutputStream();
		DataOutputStream d = new DataOutputStream(bos);
		int vc = m.vertexCount, fc = m.faceCount;
		boolean bigV = false;
		for (int i = 0; i < vc; i++)
			if (Math.abs(m.vertexX[i]) > 32000 || Math.abs(m.vertexY[i]) > 32000 || Math.abs(m.vertexZ[i]) > 32000) bigV = true;
		int flags = 0;
		if (m.faceTransparencies != null) flags |= 1;
		if (m.faceTextures != null) flags |= 2;
		if (m.faceRenderTypes != null) flags |= 4;
		int[] packed = m.packedVertexGroups;
		if (packed == null && m.vertexGroups != null)
		{
			packed = new int[vc];
			for (int g = 0; g < m.vertexGroups.length; g++)
				if (m.vertexGroups[g] != null) for (int v : m.vertexGroups[g]) packed[v] = g;
		}
		if (packed != null) flags |= 8;
		if (m.packedTransparencyVertexGroups != null) flags |= 16;
		if (bigV) flags |= 32;
		if (m.faceRenderPriorities != null) flags |= 64;
		d.writeInt(0x4F4D3031); // "OM01"
		d.writeInt(vc);
		d.writeInt(fc);
		d.writeByte(flags);
		d.writeByte(m.priority);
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
		if ((flags & 8) != 0) for (int i = 0; i < vc; i++) d.writeByte(packed[i]);
		if ((flags & 16) != 0) for (int i = 0; i < fc; i++) d.writeByte(m.packedTransparencyVertexGroups[i]);
		if ((flags & 64) != 0) d.write(m.faceRenderPriorities, 0, fc);
		return bos.toByteArray();
	}

	/** Packs thumbnails into 10x10 sheets. */
	public static class Sheet
	{
		static final int CELL = Renderer.SIZE, GRID = 10;
		Path dir; BufferedImage img; int n = 0, sheetNo = 0;
		Sheet(Path dir) throws IOException { this.dir = dir; Files.createDirectories(dir); }
		void add(int[] px) throws IOException
		{
			if (img == null) img = new BufferedImage(CELL * GRID, CELL * GRID, BufferedImage.TYPE_INT_ARGB);
			int c = n % (GRID * GRID);
			img.setRGB((c % GRID) * CELL, (c / GRID) * CELL, CELL, CELL, px, 0, CELL);
			n++;
			if (n % (GRID * GRID) == 0) flush();
		}
		void flush() throws IOException
		{
			if (img == null) return;
			ImageIO.write(img, "png", dir.resolve(sheetNo + ".png").toFile());
			sheetNo++;
			img = null;
		}
		void finish() throws IOException { flush(); }
	}
}
