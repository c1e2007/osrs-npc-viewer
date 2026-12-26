import { ask, renderer } from './gl.js';

const $ = (s) => document.querySelector(s);
const view = renderer($('#c'));
let rows = [], shown = [], model = null, current = 0, yaw = Math.PI + 0.5, pitch = 0.2, zoom = 1;

function draw() {
  requestAnimationFrame(() => {
    if (!model) { view.draw([], { yaw, pitch, sky: [0.23, 0.29, 0.16] }); return; }
    const dist = model.radius * 2.4 * zoom;
    // the camera circles the middle of the model
    const f = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const offset = model.middle.map((v, i) => f[i] * dist - v);
    view.draw([{ list: model.list, offset }], { yaw, pitch, sky: [0.23, 0.29, 0.16], near: Math.max(1, model.radius / 50), far: model.radius * 40, bright: 1.7 });
  });
}
view.changed = draw;

async function show(row) {
  const [id, name, level, models, recolours] = row, mine = ++current;
  history.replaceState(null, '', '#' + id);
  $('#status').textContent = `Loading ${name}…`;
  try {
    const made = await ask('npc', { models, recolours });
    if (mine !== current) return;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of made.batches) {
      for (let i = 0; i < b.vertices.length; i += 6) {
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.vertices[i + k]); hi[k] = Math.max(hi[k], b.vertices[i + k]); }
      }
    }
    if (model) view.drop(model.list);
    model = made.batches.length ? {
      list: view.upload(made.batches), middle: lo.map((v, k) => (v + hi[k]) / 2),
      radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 || 1,
    } : null;
    zoom = 1;
    $('#status').textContent = `${name} (ID ${id})${level ? ` · level ${level}` : ''}` + (model ? '' : ' · its model could not be read');
    draw();
  } catch (e) {
    $('#status').textContent = `${name} could not be loaded: ${e.message}`;
  }
}

function list() {
  const q = $('#q').value.trim().toLowerCase(), fight = $('#fight').checked;
  shown = rows.filter((r) => (!q || r[1].toLowerCase().includes(q) || String(r[0]) === q) && (!fight || r[2] > 0));
  if ($('#new').checked) shown.reverse();
  $('#count').textContent = `${shown.length.toLocaleString()} NPCs` + (shown.length > 400 ? ', showing 400' : '');
  $('#list').replaceChildren(...shown.slice(0, 400).map((row) => {
    const li = document.createElement('li'), s = document.createElement('span');
    s.textContent = row[0];
    li.append(s, row[1] + (row[2] ? ` (${row[2]})` : ''));
    li.onclick = () => { $('#list li.on')?.classList.remove('on'); li.classList.add('on'); show(row); };
    return li;
  }));
}

let drag = null;
const canvas = $('#c');
canvas.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
canvas.onpointermove = (e) => {
  if (!drag) return;
  yaw += (e.clientX - drag[0]) * 0.01;
  pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - drag[1]) * 0.01));
  drag = [e.clientX, e.clientY];
  draw();
};
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom *= e.deltaY < 0 ? 1 / 1.12 : 1.12; draw(); }, { passive: false });
addEventListener('resize', draw);
for (const id of ['#q', '#new', '#fight']) $(id).addEventListener('input', list);

fetch('data/rs3/npcs.json').then((r) => r.json()).then((all) => {
  rows = all;
  list();
  const row = rows.find((r) => r[0] === +location.hash.slice(1));
  if (row) show(row);
  draw();
});
