import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { hslToRgb, resetAnim, applyFrame } from './model.js';

// 3D view of one merged model, with frame animation support.
export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 100000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-1, 2, 1.5);
    this.scene.add(sun);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.textures = {};
    this.anim = null;
    this.speed = 1;
    this.paused = false;
    this.last = performance.now();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    const loop = (t) => { this.tick(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const w = this.container.clientWidth || 400, h = this.container.clientHeight || 400;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setModel(model) {
    this.clear();
    this.model = model;
    const fc = model.fc;
    // per-face colour, skipping hidden faces
    const vis = [];
    for (let f = 0; f < fc; f++) {
      const t = model.tex[f];
      if (t === -1 && (model.rtype[f] & 3) === 2) continue;
      vis.push(f);
    }
    this.faces = vis;
    const n = vis.length;
    const pos = new Float32Array(n * 9), nor = new Float32Array(n * 9), col = new Float32Array(n * 12);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 4));
    this.geom = geom;
    this.updateColors();
    this.updatePositions();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, alphaTest: 0.02 });
    this.mesh = new THREE.Mesh(geom, mat);
    this.group.add(this.mesh);
    this.frame();
  }

  updateColors() {
    const m = this.model, col = this.geom.attributes.color.array;
    let o = 0;
    for (const f of this.faces) {
      let hsl = m.color[f];
      // RuneScape tints textures with the face colour, so only plain white faces take the texture's colour
      if (m.tex[f] !== -1 && this.textures[m.tex[f]] !== undefined && (!this.rs || hsl === 127)) hsl = this.textures[m.tex[f]];
      const rgb = hslToRgb(hsl);
      const r = ((rgb >> 16) & 255) / 255, g = ((rgb >> 8) & 255) / 255, b = (rgb & 255) / 255;
      const a = 1 - m.alpha[f] / 255;
      for (let k = 0; k < 3; k++) { col[o++] = r; col[o++] = g; col[o++] = b; col[o++] = a; }
    }
    this.geom.attributes.color.needsUpdate = true;
  }

  updatePositions() {
    const m = this.model, pos = this.geom.attributes.position.array, nor = this.geom.attributes.normal.array;
    // smooth normals per vertex for gouraud faces
    const vn = new Float32Array(m.vc * 3);
    const fnorm = new Float32Array(m.fc * 3);
    for (let f = 0; f < m.fc; f++) {
      const a = m.fa[f], b = m.fb[f], c = m.fc3[f];
      const ax = m.vx[a], ay = -m.vy[a], az = -m.vz[a];
      const ux = m.vx[b] - ax, uy = -m.vy[b] - ay, uz = -m.vz[b] - az;
      const wx = m.vx[c] - ax, wy = -m.vy[c] - ay, wz = -m.vz[c] - az;
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      fnorm[f * 3] = nx; fnorm[f * 3 + 1] = ny; fnorm[f * 3 + 2] = nz;
      for (const v of [a, b, c]) { vn[v * 3] += nx; vn[v * 3 + 1] += ny; vn[v * 3 + 2] += nz; }
    }
    let o = 0;
    for (const f of this.faces) {
      const flat = (m.rtype[f] & 3) === 1;
      for (const v of [m.fa[f], m.fb[f], m.fc3[f]]) {
        pos[o] = m.vx[v]; pos[o + 1] = -m.vy[v]; pos[o + 2] = -m.vz[v];
        let nx, ny, nz;
        if (flat) { nx = fnorm[f * 3]; ny = fnorm[f * 3 + 1]; nz = fnorm[f * 3 + 2]; }
        else { nx = vn[v * 3]; ny = vn[v * 3 + 1]; nz = vn[v * 3 + 2]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        o += 3;
      }
    }
    this.geom.attributes.position.needsUpdate = true;
    this.geom.attributes.normal.needsUpdate = true;
    this.geom.computeBoundingSphere();
  }

  frame() {
    const box = new THREE.Box3().setFromObject(this.mesh);
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) || 100;
    this.controls.target.copy(center);
    this.camera.position.set(center.x + r * 0.9, center.y + r * 0.45, center.z + r * 1.6);
    this.camera.near = r / 100; this.camera.far = r * 100;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  // anim: { frames: [{frame, fm, len}] }
  play(anim) {
    this.anim = anim;
    this.animIndex = 0;
    this.animTime = 0;
    this.showFrame();
  }

  stop() {
    this.anim = null;
    if (this.model) { resetAnim(this.model); this.updatePositions(); this.updateColors(); }
  }

  showFrame() {
    const m = this.model;
    resetAnim(m);
    const fr = this.anim.frames[this.animIndex];
    if (fr) applyFrame(m, fr.frame, fr.fm, this.rs);
    this.updatePositions();
    this.updateColors();
  }

  tick(t) {
    const dt = Math.min(200, t - this.last);
    this.last = t;
    if (this.anim && !this.paused && this.anim.frames.length > 0) {
      this.animTime += dt * this.speed;
      let changed = false, guard = 0;
      while (guard++ < 50) {
        const len = Math.max(1, this.anim.frames[this.animIndex].len) * 20; // client ticks are 20ms
        if (this.animTime < len) break;
        this.animTime -= len;
        this.animIndex = (this.animIndex + 1) % this.anim.frames.length;
        changed = true;
      }
      if (changed) this.showFrame();
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  clear() {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh = null; }
    this.anim = null;
  }
}
