import net.runelite.cache.definitions.ModelDefinition;
import net.runelite.cache.models.JagexColor;
import java.util.*;

/** Small software rasterizer for catalog thumbnails. */
public class Renderer
{
	static final int SIZE = 96, SS = 2, W = SIZE * SS;
	static final double YAW = Math.toRadians(-35), PITCH = Math.toRadians(-18);

	public int[] render(ModelDefinition[] parts, short[] rf, short[] rr, short[] tf, short[] tr, int sx, int sy, int sz, Map<Integer, Short> texColor)
	{
		int[] outPx = new int[SIZE * SIZE];
		// gather
		int vtot = 0, ftot = 0;
		for (ModelDefinition m : parts) { vtot += m.vertexCount; ftot += m.faceCount; }
		if (vtot == 0) return outPx;
		double[] X = new double[vtot], Y = new double[vtot], Z = new double[vtot];
		int[] fa = new int[ftot], fb = new int[ftot], fcI = new int[ftot], col = new int[ftot], alpha = new int[ftot];
		int vo = 0, fo = 0, fn = 0;
		double cy = Math.cos(YAW), syw = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
		for (ModelDefinition m : parts)
		{
			for (int i = 0; i < m.vertexCount; i++)
			{
				double x = m.vertexX[i] * sx / 128.0, y = -m.vertexY[i] * sy / 128.0, z = m.vertexZ[i] * sz / 128.0;
				// yaw around Y
				double x1 = x * cy - z * syw, z1 = x * syw + z * cy;
				// pitch around X
				double y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
				X[vo + i] = x1; Y[vo + i] = y2; Z[vo + i] = z2;
			}
			for (int i = 0; i < m.faceCount; i++)
			{
				int a = m.faceTransparencies != null ? (m.faceTransparencies[i] & 0xFF) : 0;
				int type = m.faceRenderTypes != null ? (m.faceRenderTypes[i] & 3) : 0;
				int tex = m.faceTextures != null ? m.faceTextures[i] : -1;
				if (a == 255) continue;
				short c = m.faceColors[i];
				if (tex != -1 && tf != null) for (int k = 0; k < tf.length; k++) if (tf[k] == tex) tex = tr[k];
				if (tex == -1)
				{
					if (type == 2) continue;
					if (rf != null) for (int k = 0; k < rf.length; k++) if (rf[k] == c) { c = rr[k]; break; }
				}
				else
				{
					Short tc = texColor.get(tex);
					c = tc != null ? tc : c;
				}
				fa[fn] = vo + m.faceIndices1[i]; fb[fn] = vo + m.faceIndices2[i]; fcI[fn] = vo + m.faceIndices3[i];
				col[fn] = JagexColor.HSLtoRGB(c, JagexColor.BRIGHTNESS_MAX);
				alpha[fn] = a;
				fn++;
			}
			vo += m.vertexCount;
		}
		if (fn == 0) return outPx;
		// bounds over used verts
		double minX = 1e18, maxX = -1e18, minY = 1e18, maxY = -1e18;
		for (int f = 0; f < fn; f++)
			for (int v : new int[]{fa[f], fb[f], fcI[f]})
			{
				minX = Math.min(minX, X[v]); maxX = Math.max(maxX, X[v]);
				minY = Math.min(minY, Y[v]); maxY = Math.max(maxY, Y[v]);
			}
		double span = Math.max(maxX - minX, maxY - minY);
		if (span <= 0) return outPx;
		double scale = (W * 0.88) / span;
		double ox = W / 2.0 - (minX + maxX) / 2 * scale, oy = W / 2.0 + (minY + maxY) / 2 * scale;
		double[] px = new double[vtot], py = new double[vtot];
		for (int i = 0; i < vtot; i++) { px[i] = ox + X[i] * scale; py[i] = oy - Y[i] * scale; }
		int[] buf = new int[W * W];
		double[] zb = new double[W * W];
		Arrays.fill(zb, -1e18);
		// light from upper-left-front
		double lx = -0.45, ly = 0.75, lz = 0.5;
		double ll = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ll; ly /= ll; lz /= ll;
		for (int pass = 0; pass < 2; pass++)
		for (int f = 0; f < fn; f++)
		{
			if ((alpha[f] > 0) != (pass == 1)) continue;
			int a = fa[f], b = fb[f], c = fcI[f];
			double ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a];
			double vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a];
			double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
			double nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
			if (nl == 0) continue;
			nx /= nl; ny /= nl; nz /= nl;
			// OSRS winding: faces toward viewer when nz < 0 in this space (cull backfaces)
			double facing = -nz;
			if (facing < 0) { nx = -nx; ny = -ny; nz = -nz; }
			double d = Math.max(0, -(nx * lx) + ny * ly + (-nz) * lz);
			double inten = 0.55 + 0.6 * d;
			int rgb = col[f];
			int r = Math.min(255, (int) (((rgb >> 16) & 255) * inten));
			int g = Math.min(255, (int) (((rgb >> 8) & 255) * inten));
			int bl = Math.min(255, (int) ((rgb & 255) * inten));
			int shaded = (r << 16) | (g << 8) | bl;
			raster(px[a], py[a], Z[a], px[b], py[b], Z[b], px[c], py[c], Z[c], shaded, alpha[f], buf, zb);
		}
		// downsample
		for (int y = 0; y < SIZE; y++)
			for (int x = 0; x < SIZE; x++)
			{
				int ar = 0, ag = 0, ab = 0, aa = 0;
				for (int j = 0; j < SS; j++)
					for (int i = 0; i < SS; i++)
					{
						int p = buf[(y * SS + j) * W + x * SS + i];
						int al = (p >>> 24);
						aa += al; ar += ((p >> 16) & 255) * al; ag += ((p >> 8) & 255) * al; ab += (p & 255) * al;
					}
				if (aa == 0) continue;
				outPx[y * SIZE + x] = ((aa / (SS * SS)) << 24) | ((ar / aa) << 16) | ((ag / aa) << 8) | (ab / aa);
			}
		return outPx;
	}

	static void raster(double x0, double y0, double z0, double x1, double y1, double z1, double x2, double y2, double z2, int rgb, int alpha, int[] buf, double[] zb)
	{
		int minx = (int) Math.max(0, Math.floor(Math.min(x0, Math.min(x1, x2))));
		int maxx = (int) Math.min(W - 1, Math.ceil(Math.max(x0, Math.max(x1, x2))));
		int miny = (int) Math.max(0, Math.floor(Math.min(y0, Math.min(y1, y2))));
		int maxy = (int) Math.min(W - 1, Math.ceil(Math.max(y0, Math.max(y1, y2))));
		double area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
		if (Math.abs(area) < 1e-9) return;
		for (int y = miny; y <= maxy; y++)
			for (int x = minx; x <= maxx; x++)
			{
				double sx = x + 0.5, sy = y + 0.5;
				double w0 = ((x1 - sx) * (y2 - sy) - (x2 - sx) * (y1 - sy)) / area;
				double w1 = ((x2 - sx) * (y0 - sy) - (x0 - sx) * (y2 - sy)) / area;
				double w2 = 1 - w0 - w1;
				if (w0 < 0 || w1 < 0 || w2 < 0) continue;
				double z = w0 * z0 + w1 * z1 + w2 * z2;
				int i = y * W + x;
				// camera looks toward -z: larger z is nearer? we pick nearer = smaller z
				double depth = -z;
				if (depth <= zb[i]) continue;
				if (alpha == 0)
				{
					zb[i] = depth;
					buf[i] = 0xFF000000 | rgb;
				}
				else
				{
					double a = 1 - alpha / 255.0;
					int p = buf[i];
					int pa = p >>> 24;
					int r = (int) (((rgb >> 16) & 255) * a + ((p >> 16) & 255) * (1 - a));
					int g = (int) (((rgb >> 8) & 255) * a + ((p >> 8) & 255) * (1 - a));
					int b = (int) ((rgb & 255) * a + (p & 255) * (1 - a));
					int na = Math.min(255, (int) (pa + 255 * a * (1 - pa / 255.0)));
					if (pa == 0) { r = (rgb >> 16) & 255; g = (rgb >> 8) & 255; b = rgb & 255; }
					buf[i] = (na << 24) | (r << 16) | (g << 8) | b;
				}
			}
	}
}
