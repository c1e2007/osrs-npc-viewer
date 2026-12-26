// A small WebGL2 renderer for the decoded triangle batches, and the line to the worker.
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const pending = new Map();
let next = 0;
worker.onmessage = ({ data }) => {
  const p = pending.get(data.key);
  pending.delete(data.key);
  if (data.error) p.reject(new Error(data.error)); else p.resolve(data.value);
};
worker.onerror = (e) => console.error('worker', e.message);
export const ask = (job, args) => new Promise((resolve, reject) => {
  pending.set(++next, { resolve, reject });
  worker.postMessage({ key: next, job, args });
});

const VS = `#version 300 es
in vec3 p;in vec2 t;in vec4 c;uniform mat4 m;uniform vec3 offset;out vec3 col,at;out vec2 uv;out float far;
void main(){col=c.rgb;uv=t;at=p;gl_Position=m*vec4(p+offset,1.);far=gl_Position.w;}`;
const FS = `#version 300 es
precision highp float;in vec3 col,at;in vec2 uv;in float far;uniform sampler2D s;uniform float cut,gain,fog;uniform vec3 sky;out vec4 o;
void main(){vec4 x=texture(s,uv);if(x.a<cut)discard;
 vec3 n=normalize(cross(dFdx(at),dFdy(at)));
 vec3 lit=x.rgb*gain*col*(.95+.55*abs(dot(n,normalize(vec3(-.4,.8,-.45)))));
 o=vec4(mix(lit,sky,fog>0.?smoothstep(fog*.6,fog,far):0.),cut==.02?x.a:1.);}`;

export function renderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true });
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VS));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const U = Object.fromEntries(['m', 'offset', 'cut', 'gain', 'fog', 'sky'].map((n) => [n, gl.getUniformLocation(program, n)]));
  const A = Object.fromEntries(['p', 't', 'c'].map((n) => [n, gl.getAttribLocation(program, n)]));
  const textures = new Map();

  // Floor textures are detail on top of the map's own floor colour, so they are evened out to that colour.
  function even(image) {
    const c = new OffscreenCanvas(16, 16), g = c.getContext('2d');
    g.drawImage(image, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    let sum = 0, n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 16) { sum += d[k] + d[k + 1] + d[k + 2]; n++; }
    return n ? Math.min(6, (255 * 3 * n * 0.85) / Math.max(1, sum)) : 1;
  }

  const api = {
    gl,
    changed: () => {},
    texture(id) {
      let t = textures.get(id);
      if (t) return t;
      t = { tex: gl.createTexture(), gain: 1 };
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      textures.set(id, t);
      if (id) {
        ask('texture', { id }).then((blob) => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then((image) => {
          gl.bindTexture(gl.TEXTURE_2D, t.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
          gl.generateMipmap(gl.TEXTURE_2D);
          t.gain = even(image);
          api.changed();
        }).catch((e) => console.warn('texture', id, e.message));
      }
      return t;
    },
    upload(batches) {
      return batches.map((b) => {
        const vao = gl.createVertexArray(), vertices = gl.createBuffer(), indices = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
        gl.bufferData(gl.ARRAY_BUFFER, b.vertices, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.indices, gl.STATIC_DRAW);
        for (const [a, size, type, offset] of [[A.p, 3, gl.FLOAT, 0], [A.t, 2, gl.FLOAT, 12], [A.c, 4, gl.UNSIGNED_BYTE, 20]]) {
          gl.enableVertexAttribArray(a);
          gl.vertexAttribPointer(a, size, type, type === gl.UNSIGNED_BYTE, 24, offset);
        }
        gl.bindVertexArray(null);
        return { vao, vertices, indices, count: b.indices.length, alpha: b.alpha, t: api.texture(b.tex) };
      });
    },
    drop(list) {
      for (const d of list) { gl.deleteBuffer(d.vertices); gl.deleteBuffer(d.indices); gl.deleteVertexArray(d.vao); }
    },
    /** chunks: [{list, offset}] with offset measured from the eye */
    draw(chunks, { yaw, pitch, fog = 0, sky = [0.45, 0.55, 0.68], near = 100, far = 400000, bright = 1 }) {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(...sky, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), f = 1 / Math.tan(0.45);
      const view = [[cy, 0, -sy], [sy * sp, cp, cy * sp], [sy * cp, -sp, cy * cp]];   // right, up, forward
      const sc = [(f * h) / w, f, (far + near) / (far - near)], m = new Float32Array(16);
      for (let c = 0; c < 3; c++) { m[c * 4] = view[0][c] * sc[0]; m[c * 4 + 1] = view[1][c] * sc[1]; m[c * 4 + 2] = view[2][c] * sc[2]; m[c * 4 + 3] = view[2][c]; }
      m[14] = (-2 * far * near) / (far - near);
      gl.uniformMatrix4fv(U.m, false, m);
      gl.uniform1f(U.fog, fog);
      gl.uniform3f(U.sky, ...sky);
      // solid and cut-out surfaces first, then the see-through ones over them
      for (const clear of [false, true]) {
        if (clear) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4); }
        for (const { list, offset } of chunks) {
          gl.uniform3f(U.offset, ...offset);
          for (const d of list) {
            if ((d.alpha === -2) !== clear) continue;
            gl.uniform1f(U.cut, clear ? 0.02 : d.alpha);
            gl.uniform1f(U.gain, bright * (d.alpha === -3 ? d.t.gain : 1));
            gl.bindTexture(gl.TEXTURE_2D, d.t.tex);
            gl.bindVertexArray(d.vao);
            gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, 0);
          }
        }
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    },
  };
  return api;
}
