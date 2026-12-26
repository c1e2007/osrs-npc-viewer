// Does the downloading and decoding off the page's thread.
import { Batches, mesh, rgb, square, squares, texturePng, textureOf } from './decode.js';

async function npc(models, recolours) {
  const change = new Map(recolours), batches = new Batches();
  for (const id of models) {
    for (const part of await mesh(id)) {
      const [tex, alpha] = await textureOf(part.material);
      const b = batches.get(tex, alpha), made = new Map(), { positions, uvs, colours } = part;
      for (const i of part.idx) {
        let v = made.get(i);
        if (v === undefined) {
          const colour = colours ? colours[i] : 127;
          v = Batches.vertex(b, positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], uvs[i * 2], uvs[i * 2 + 1], rgb(change.get(colour) ?? colour));
          made.set(i, v);
        }
        b.idx.push(v);
      }
    }
  }
  return { batches: batches.done() };
}

const jobs = {
  squares,
  square: ({ x, y, level }) => square(x, y, level),
  npc: ({ models, recolours }) => npc(models, recolours),
  texture: ({ id }) => texturePng(id),
};

self.onmessage = async ({ data: { key, job, args } }) => {
  try {
    const value = await jobs[job](args || {});
    const move = value && value.batches ? value.batches.flatMap((b) => [b.vertices.buffer, b.indices.buffer]) : [];
    self.postMessage({ key, value }, move);
  } catch (e) {
    console.error(e);
    self.postMessage({ key, error: e.message });
  }
};
