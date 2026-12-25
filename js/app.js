import { fetchGz, parseModel, mergeModels, parseFrames } from './model.js';
import { Viewer } from './viewer.js';

const CELL = 96, GRID = 10, CARD_W = 150, CARD_H = 160;
const NPC_ANIM_NAMES = ['Standing', 'Walking', 'Running', 'Turn around', 'Turn left', 'Turn right', 'Idle turn left', 'Idle turn right', 'Crawling'];

const state = { kind: 'npc', cache: null, caches: [], data: {}, list: [], textures: {} };
const $ = (s) => document.querySelector(s);
const grid = $('#grid'), spacer = $('#spacer'), scroller = $('#scroller');

// ---------- data ----------
const dir = () => state.cache.dir;
async function loadKind(kind) {
  const key = state.cache.id + '/' + kind;
  if (state.data[key]) return state.data[key];
  $('#status').textContent = 'Loading…';
  const raw = await (await fetch(`${dir()}/${kind}s.json`)).json();
  const d = dir();
  const items = raw.map((r, i) => kind === 'npc'
    ? { kind, dir: d, thumb: i, id: r[0], name: r[1], combat: r[2], size: r[3], models: r[4], recolor: r[5], retexture: r[6], sx: r[7], sy: r[8], sz: r[7], anims: r[9], fm: r[10], labels: r[13] }
    : { kind, dir: d, thumb: i, id: r[0], name: r[1], combat: -1, size: r[2], models: r[4], recolor: r[5], retexture: r[6], sx: r[7], sy: r[8], sz: r[9], anims: [r[10]], fm: r[11] });
  state.data[key] = items;
  return items;
}

function applyFilter() {
  const items = state.data[state.cache.id + '/' + state.kind] || [];
  const q = $('#filter').value.trim().toLowerCase();
  const animOnly = $('#animonly').checked;
  let list = items.filter((it) => (!q || it.name.toLowerCase().includes(q)) && (!animOnly || it.fm >= 0));
  const sort = $('#sort').value;
  if (sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  else if (sort === 'combat') list = list.slice().sort((a, b) => b.combat - a.combat || a.name.localeCompare(b.name));
  state.list = list;
  $('#status').textContent = `${list.length.toLocaleString()} ${state.kind === 'npc' ? 'NPCs' : 'objects'}`;
  scroller.scrollTop = 0;
  layout();
}

// ---------- virtual grid ----------
let cols = 1;
function layout() {
  cols = Math.max(1, Math.floor(grid.clientWidth / CARD_W));
  const rows = Math.ceil(state.list.length / cols);
  spacer.style.height = rows * CARD_H + 'px';
  draw();
}

function cardHtml(it) {
  const sheet = Math.floor(it.thumb / (GRID * GRID)), c = it.thumb % (GRID * GRID);
  const bx = -(c % GRID) * CELL, by = -Math.floor(c / GRID) * CELL;
  const lvl = it.combat > 0 ? `<span class="lvl">lvl ${it.combat}</span>` : '';
  const anim = it.fm >= 0 ? '<span class="anim" title="Has animations">▶</span>' : '';
  return `<div class="thumb" style="background-image:url(${it.dir}/thumbs/${it.kind}/${sheet}.webp);background-position:${bx}px ${by}px"></div>` +
    `<div class="name">${escapeHtml(it.name)}</div><div class="meta">#${it.id} ${lvl}${anim}</div>`;
}

let drawPending = false;
function draw() {
  drawPending = false;
  const top = scroller.scrollTop, h = scroller.clientHeight;
  const first = Math.max(0, Math.floor(top / CARD_H) - 2);
  const last = Math.min(Math.ceil(state.list.length / cols), Math.ceil((top + h) / CARD_H) + 2);
  const offset = (grid.clientWidth - cols * CARD_W) / 2;
  let html = '';
  for (let r = first; r < last; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (i >= state.list.length) break;
      html += `<div class="card" data-i="${i}" style="left:${offset + c * CARD_W}px;top:${r * CARD_H}px">${cardHtml(state.list[i])}</div>`;
    }
  }
  spacer.innerHTML = html;
}
scroller.addEventListener('scroll', () => { if (!drawPending) { drawPending = true; requestAnimationFrame(draw); } });
window.addEventListener('resize', layout);
spacer.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) openItem(state.list[+card.dataset.i]);
});

function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- viewer ----------
let viewer = null;
const modelCache = new Map(), frameCache = new Map(), fmCache = new Map(), animListCache = new Map();
const cached = (map, url, load) => { if (!map.has(url)) map.set(url, load(url)); return map.get(url); };
const getModel = (d, id) => cached(modelCache, `${d}/m/${id}.bin`, (u) => fetchGz(u).then(parseModel).catch(() => null));
const getFrames = (d, a) => cached(frameCache, `${d}/fr/${a}.bin`, (u) => fetchGz(u).then(parseFrames));
const getFm = (d, id) => cached(fmCache, `${d}/fm/${id}.json`, (u) => fetch(u).then((r) => r.json()));
const getAnimList = (d, fm) => cached(animListCache, `${d}/anims/${fm}.json`, (u) => fetch(u).then((r) => r.json()));

let current = null;
async function openItem(it) {
  current = it;
  location.hash = `${state.cache.id}/${it.kind}/${it.id}`;
  $('#modal').hidden = false;
  $('#m-title').textContent = it.name;
  $('#m-sub').textContent = `${it.kind === 'npc' ? 'NPC' : 'Object'} #${it.id}` + (it.combat > 0 ? ` · combat ${it.combat}` : '') + ` · models ${it.models.join(', ')}`;
  $('#own').innerHTML = ''; $('#others').innerHTML = ''; $('#others-filter').value = ''; $('#anim-note').textContent = '';
  if (!viewer) viewer = new Viewer($('#view'));
  viewer.resize();
  viewer.textures = state.textures;
  const parts = (await Promise.all(it.models.map((m) => getModel(it.dir, m)))).filter(Boolean);
  if (current !== it) return;
  if (!parts.length) { $('#anim-note').textContent = 'Model could not be loaded.'; return; }
  const model = mergeModels(parts, it.recolor, it.retexture, it.sx, it.sy, it.sz);
  viewer.setModel(model);
  await buildAnimLists(it);
}

async function buildAnimLists(it) {
  const own = $('#own'), others = $('#others'), note = $('#anim-note');
  if (it.fm < 0) {
    const hasAnim = it.anims.some((a) => a >= 0);
    note.textContent = hasAnim
      ? 'This one uses the newer skeleton animation system, which the viewer can\'t play yet.'
      : 'No animations for this one.';
    $('#others-count').textContent = '0';
    return;
  }
  const list = await getAnimList(it.dir, it.fm);
  if (current !== it) return;
  const ownIds = new Set();
  const mk = (sid, label, parent) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = 'animbtn';
    b.onclick = () => playSeq(it.dir, sid, list[sid], b);
    parent.appendChild(b);
    return b;
  };
  let firstBtn = null;
  it.anims.forEach((sid, i) => {
    if (sid < 0 || ownIds.has(sid) || !list[sid]) return;
    ownIds.add(sid);
    const label = it.labels ? it.labels[i] : it.kind === 'npc' ? NPC_ANIM_NAMES[i] : 'Idle';
    const b = mk(sid, `${label} (${sid})`, own);
    firstBtn = firstBtn || b;
  });
  const rest = Object.keys(list).map(Number).filter((s) => !ownIds.has(s)).sort((a, b) => a - b);
  $('#others-count').textContent = rest.length;
  for (const sid of rest) mk(sid, `Animation ${sid}`, others);
  if (firstBtn) firstBtn.click();
}

async function playSeq(d, sid, seq, btn) {
  document.querySelectorAll('.animbtn.on').forEach((b) => b.classList.remove('on'));
  btn.classList.add('on');
  const [frameIds, lengths] = seq;
  const archives = [...new Set(frameIds.map((f) => f >>> 16))];
  const loaded = await Promise.all(archives.map((a) => getFrames(d, a)));
  const byArchive = new Map(archives.map((a, i) => [a, loaded[i]]));
  const frames = [];
  for (let i = 0; i < frameIds.length; i++) {
    const fr = byArchive.get(frameIds[i] >>> 16)?.get(frameIds[i] & 0xFFFF);
    if (!fr) continue;
    frames.push({ frame: fr, fmId: fr.fm, len: lengths[i] });
  }
  const fms = await Promise.all([...new Set(frames.map((f) => f.fmId))].map(async (id) => [id, await getFm(d, id)]));
  const fmMap = new Map(fms);
  frames.forEach((f) => { f.fm = fmMap.get(f.fmId); });
  if (!btn.classList.contains('on')) return;
  viewer.play({ frames });
  $('#anim-note').textContent = `Playing animation ${sid} · ${frames.length} frames`;
}

function closeModal() {
  $('#modal').hidden = true;
  if (viewer) viewer.clear();
  current = null;
  history.replaceState(null, '', location.pathname);
}

// ---------- ui wiring ----------
async function setKind(kind) {
  state.kind = kind;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.kind === kind));
  $('#sort option[value=combat]').hidden = kind !== 'npc';
  if (kind !== 'npc' && $('#sort').value === 'combat') $('#sort').value = 'id';
  await loadKind(kind);
  applyFilter();
}

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setKind(t.dataset.kind)));
let ft;
$('#filter').addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(applyFilter, 150); });
$('#sort').addEventListener('change', applyFilter);
$('#animonly').addEventListener('change', applyFilter);
$('#close').addEventListener('click', closeModal);
$('#others-filter').addEventListener('input', () => {
  const q = $('#others-filter').value.trim();
  document.querySelectorAll('#others .animbtn').forEach((b) => { b.hidden = q && !b.textContent.includes(q); });
});
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
$('#pause').addEventListener('click', () => { if (!viewer) return; viewer.paused = !viewer.paused; $('#pause').textContent = viewer.paused ? 'Play' : 'Pause'; });
$('#speed').addEventListener('input', () => { if (viewer) viewer.speed = +$('#speed').value; $('#speed-val').textContent = $('#speed').value + 'x'; });
$('#stop').addEventListener('click', () => { if (viewer) viewer.stop(); document.querySelectorAll('.animbtn.on').forEach((b) => b.classList.remove('on')); $('#anim-note').textContent = ''; });

async function setCache(id) {
  state.cache = state.caches.find((c) => c.id === id) || state.caches[0];
  $('#cache').value = state.cache.id;
  state.textures = await (await fetch(`${dir()}/textures.json`)).json();
  if (viewer) viewer.textures = state.textures;
  await setKind(state.kind);
}
$('#cache').addEventListener('change', () => setCache($('#cache').value));

(async function init() {
  state.caches = await (await fetch('data/caches.json')).json();
  $('#cache').innerHTML = state.caches.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  let m = location.hash.match(/^#(\w+)\/(npc|loc)\/(\d+)$/);
  const old = location.hash.match(/^#(npc|loc)\/(\d+)$/);
  if (!m && old) m = [null, 'osrs243', old[1], old[2]];
  if (m) state.kind = m[2];
  await setCache(m ? m[1] : state.caches[0].id);
  if (m) {
    const it = state.data[state.cache.id + '/' + m[2]].find((x) => x.id === +m[3]);
    if (it) openItem(it);
  }
})();
