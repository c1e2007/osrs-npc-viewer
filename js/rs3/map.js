// The fly-around world map: squares load around the camera as it moves.
import { ask, renderer } from './gl.js';

const $ = (s) => document.querySelector(s);
const SIZE = 64 * 512;               // one map square in world units
const view = renderer($('#c'));
const chunks = new Map();            // "x,y" -> {x, y, list, ground}
let known = new Set(), pos = [50.5 * SIZE, 9000, 49.7 * SIZE], yaw = 0, pitch = 0.75, loading = null, settle = true, failed = new Set();

const level = () => +$('#level').value;
const radius = () => +$('#radius').value;
const here = () => [Math.floor(pos[0] / SIZE), Math.floor(pos[2] / SIZE)];

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const fog = (radius() + 0.9) * SIZE * 1.4;
    view.draw([...chunks.values()].map((c) => ({ list: c.list, offset: [c.x * SIZE - pos[0], -pos[1], c.y * SIZE - pos[2]] })),
      { yaw, pitch, fog, far: SIZE * 8 });
  });
}
view.changed = draw;

// the next square to load: the nearest one around the camera that is not there yet
function wanted() {
  const [cx, cy] = here(), r = radius();
  const near = [];
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) near.push([cx + i, cy + j]);
  near.sort((a, b) => Math.hypot(a[0] + 0.5 - pos[0] / SIZE, a[1] + 0.5 - pos[2] / SIZE) - Math.hypot(b[0] + 0.5 - pos[0] / SIZE, b[1] + 0.5 - pos[2] / SIZE));
  return near.filter(([x, y]) => known.has(`${x},${y}`) && !chunks.has(`${x},${y}`) && !failed.has(`${x},${y}`));
}

async function stream() {
  const [cx, cy] = here();
  for (const [key, c] of chunks) {
    if (Math.max(Math.abs(c.x - cx), Math.abs(c.y - cy)) > radius() + (radius() ? 1 : 0)) { view.drop(c.list); chunks.delete(key); }
  }
  if (loading) return;
  const [first] = wanted();
  if (!first) { status(); return; }
  const [x, y] = first, floors = level();
  loading = `${x},${y}`;
  status();
  try {
    const made = await ask('square', { x, y, level: floors });
    if (floors === level()) {
      chunks.set(loading, { x, y, ground: made.ground, list: view.upload(made.batches) });
      // after a jump, stand back from the ground of the square we landed on
      if (settle && x === here()[0] && y === here()[1]) { pos[1] = made.ground + 9000; settle = false; }
    }
  } catch (e) {
    console.error(e);
    failed.add(loading);
    $('#status').textContent = `Square ${x}, ${y} could not be loaded: ${e.message}`;
  }
  loading = null;
  draw();
  stream();
}

function status() {
  const tx = Math.floor(pos[0] / 512), ty = Math.floor(pos[2] / 512), left = wanted().length;
  $('#status').textContent = `Tile ${tx}, ${ty}` + (left ? ` · loading ${left} square${left > 1 ? 's' : ''} (the first visit takes a while)`
    : chunks.size ? '' : ' · nothing here');
}

function jump(tx, ty) {
  pos = [tx * 512, 9000, ty * 512 - 9000];
  yaw = 0; pitch = 0.75; settle = true; failed.clear();
  $('#tx').value = tx; $('#ty').value = ty;
  const ground = chunks.get(here().join(','));
  if (ground) { pos[1] = ground.ground + 9000; settle = false; }
  draw(); stream(); remember();
}

let saver = 0;
function remember() {
  clearTimeout(saver);
  saver = setTimeout(() => history.replaceState(null, '', `#${Math.round(pos[0] / 512)},${Math.round(pos[2] / 512)}`), 400);
}

// ---------- flying ----------
function move(ahead, side, up) {
  const s = Math.sin(yaw), c = Math.cos(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  pos[0] += s * cp * ahead + c * side;
  pos[1] += -sp * ahead + up;
  pos[2] += c * cp * ahead - s * side;
  settle = false;
  draw(); remember();
}
const keys = new Set();
let last = 0;
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const k = (name) => (keys.has(name) ? 1 : 0), speed = (keys.has('shift') ? 36000 : 9000) * dt;
  const ahead = k('w') + k('arrowup') - k('s') - k('arrowdown'), side = k('d') + k('arrowright') - k('a') - k('arrowleft'), up = k('e') - k('q');
  if (ahead || side || up) move(ahead * speed, side * speed, up * speed);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  const key = e.key.toLowerCase();
  if (key === 'm') toggleMap(); else if (key === 'escape') $('#world').hidden = true; else keys.add(key);
  if (key.startsWith('arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

let drag = null;
const canvas = $('#c');
canvas.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); document.activeElement.blur(); };
canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
canvas.onpointermove = (e) => {
  if (!drag) return;
  yaw += (e.clientX - drag[0]) * 0.005;
  pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - drag[1]) * 0.005));
  drag = [e.clientX, e.clientY];
  draw();
};
canvas.addEventListener('wheel', (e) => { e.preventDefault(); move(e.deltaY < 0 ? 2000 : -2000, 0, 0); }, { passive: false });
addEventListener('resize', draw);
setInterval(() => { stream(); }, 700);

// ---------- world map ----------
const W = $('#w'), g = W.getContext('2d'), K = 8;
function paintMap() {
  g.clearRect(0, 0, W.width, W.height);
  g.fillStyle = '#6d6857';
  for (const key of known) { const [x, y] = key.split(',').map(Number); g.fillRect(x * K, W.height - (y + 1) * K, K - 1, K - 1); }
  g.fillStyle = '#ffd75a';
  g.fillRect((pos[0] / SIZE) * K - 5, W.height - (pos[2] / SIZE) * K - 5, 10, 10);
}
function toggleMap() { $('#world').hidden = !$('#world').hidden; if (!$('#world').hidden) paintMap(); }
$('#openmap').onclick = toggleMap;
W.onclick = (e) => {
  // the canvas is letterboxed inside its box (object-fit: contain)
  const b = W.getBoundingClientRect(), scale = Math.min(b.width / W.width, b.height / W.height);
  const x = (e.clientX - b.left - (b.width - W.width * scale) / 2) / scale;
  const y = W.height - (e.clientY - b.top - (b.height - W.height * scale) / 2) / scale;
  if (known.has(`${Math.floor(x / K)},${Math.floor(y / K)}`)) { $('#world').hidden = true; jump(Math.round((x / K) * 64), Math.round((y / K) * 64)); }
};

$('#go').onclick = () => jump(+$('#tx').value, +$('#ty').value);
for (const id of ['#tx', '#ty']) $(id).onkeydown = (e) => { if (e.key === 'Enter') $('#go').click(); };
$('#level').onchange = () => { for (const c of chunks.values()) view.drop(c.list); chunks.clear(); failed.clear(); draw(); stream(); };
$('#radius').onchange = () => { draw(); stream(); };

ask('squares').then((list) => {
  known = new Set(list.map(([x, y]) => `${x},${y}`));
  const [tx, ty] = location.hash.slice(1).split(',').map(Number);
  jump(tx || 3230, ty || 3225);
}).catch((e) => { $('#status').textContent = 'The map could not be loaded: ' + e.message; });
