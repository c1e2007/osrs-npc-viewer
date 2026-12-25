import { fetchGz, parseModel, mergeModels, parseFrames } from './model.js';
import { Viewer } from './viewer.js';

const CELL = 96, GRID = 10, CARD_W = 150, CARD_H = 160;
const NPC_ANIM_NAMES = ['Standing', 'Walking', 'Running', 'Turn around', 'Turn left', 'Turn right', 'Idle turn left', 'Idle turn right', 'Crawling'];

// Each cache has its own folder of data. `rs` marks the 2012-13 RuneScape formats.
const DATASETS = {
  osrs: { title: 'OSRS NPC & Object Viewer', base: 'data', rs: false },
  rs736: { title: 'RuneScape NPC & Object Viewer', base: 'data/rs736', rs: true },
  rs2013: { title: 'RuneScape NPC & Object Viewer', base: 'data/rs2013', rs: true },
};
const sets = {};
for (const [key, cfg] of Object.entries(DATASETS)) {
  sets[key] = { ...cfg, key, data: {}, textures: null, models: new Map(), frames: new Map(), fms: new Map(), animLists: new Map() };
}

const state = { set: sets.osrs, kind: 'npc', list: [] };
const $ = (s) => document.querySelector(s);
const grid = $('#grid'), spacer = $('#spacer'), scroller = $('#scroller');

// ---------- data ----------
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  return res.json();
}

async function loadKind(set, kind) {
  set.textures = set.textures || await getJson(`${set.base}/textures.json`);
  if (set.data[kind]) return set.data[kind];
  $('#status').textContent = 'Loading…';
  const raw = await getJson(`${set.base}/${kind}s.json`);
  const items = raw.map((r, i) => kind === 'npc'
    ? { set, kind, thumb: i, id: r[0], name: r[1], combat: r[2], size: r[3], models: r[4], recolor: r[5], retexture: r[6], sx: r[7], sy: r[8], sz: r[7], anims: r[9], fm: r[10] }
    : { set, kind, thumb: i, id: r[0], name: r[1], combat: -1, size: r[2], models: r[4], recolor: r[5], retexture: r[6], sx: r[7], sy: r[8], sz: r[9], anims: [r[10]], fm: r[11] });
  set.data[kind] = items;
  return items;
}

function applyFilter() {
  const items = state.set.data[state.kind] || [];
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
  return `<div class="thumb" style="background-image:url(${it.set.base}/thumbs/${it.kind}/${sheet}.webp);background-position:${bx}px ${by}px"></div>` +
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
const cached = (map, key, load) => { if (!map.has(key)) map.set(key, load()); return map.get(key); };
const getModel = (set, id) => cached(set.models, id, () => fetchGz(`${set.base}/m/${id}.bin`).then(parseModel).catch(() => null));
const getFrames = (set, a) => cached(set.frames, a, () => fetchGz(`${set.base}/fr/${a}.bin`).then((dv) => parseFrames(dv, set.rs)));
const getFm = (set, id) => cached(set.fms, id, () => getJson(`${set.base}/fm/${id}.json`));
const getAnimList = (set, fm) => cached(set.animLists, fm, () => getJson(`${set.base}/anims/${fm}.json`));

const itemHash = (set, kind, id) => `${set.key === 'osrs' ? '' : set.key + '/'}${kind}/${id}`;

let current = null;
async function openItem(it) {
  current = it;
  history.replaceState(null, '', '#' + itemHash(it.set, it.kind, it.id));
  $('#modal').hidden = false;
  $('#m-title').textContent = it.name;
  $('#m-sub').textContent = `${it.kind === 'npc' ? 'NPC' : 'Object'} #${it.id}` + (it.combat > 0 ? ` · combat ${it.combat}` : '') + ` · models ${it.models.join(', ')}`;
  $('#own').innerHTML = ''; $('#others').innerHTML = ''; $('#others-filter').value = ''; $('#anim-note').textContent = '';
  if (!viewer) viewer = new Viewer($('#view'));
  viewer.resize();
  viewer.textures = it.set.textures;
  viewer.rs = it.set.rs;
  const parts = (await Promise.all(it.models.map((id) => getModel(it.set, id)))).filter(Boolean);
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
  const list = await getAnimList(it.set, it.fm);
  if (current !== it) return;
  const ownIds = new Set();
  const mk = (sid, label, parent) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = 'animbtn';
    b.onclick = () => playSeq(it.set, sid, list[sid], b);
    parent.appendChild(b);
    return b;
  };
  let firstBtn = null;
  it.anims.forEach((sid, i) => {
    if (sid < 0 || ownIds.has(sid) || !list[sid]) return;
    ownIds.add(sid);
    const b = mk(sid, `${it.kind === 'npc' ? NPC_ANIM_NAMES[i] : 'Idle'} (${sid})`, own);
    firstBtn = firstBtn || b;
  });
  const rest = Object.keys(list).map(Number).filter((s) => !ownIds.has(s)).sort((a, b) => a - b);
  $('#others-count').textContent = rest.length;
  for (const sid of rest) mk(sid, `Animation ${sid}`, others);
  if (firstBtn) firstBtn.click();
}

async function playSeq(set, sid, seq, btn) {
  document.querySelectorAll('.animbtn.on').forEach((b) => b.classList.remove('on'));
  btn.classList.add('on');
  const [frameIds, lengths] = seq;
  const archives = [...new Set(frameIds.map((f) => f >>> 16))];
  const loaded = await Promise.all(archives.map((n) => getFrames(set, n)));
  const byArchive = new Map(archives.map((a, i) => [a, loaded[i]]));
  const frames = [];
  for (let i = 0; i < frameIds.length; i++) {
    const fr = byArchive.get(frameIds[i] >>> 16)?.get(frameIds[i] & 0xFFFF);
    if (!fr) continue;
    frames.push({ frame: fr, fmId: fr.fm, len: lengths[i] });
  }
  const fms = await Promise.all([...new Set(frames.map((f) => f.fmId))].map(async (id) => [id, await getFm(set, id)]));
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
  history.replaceState(null, '', location.pathname + (state.set.key === 'osrs' ? '' : '#' + state.set.key));
}

// ---------- ui wiring ----------
async function setKind(kind) {
  state.kind = kind;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.kind === kind));
  $('#sort option[value=combat]').hidden = kind !== 'npc';
  if (kind !== 'npc' && $('#sort').value === 'combat') $('#sort').value = 'id';
  const set = state.set;
  try {
    await loadKind(set, kind);
  } catch (e) {
    $('#status').textContent = 'Could not load this cache.';
    throw e;
  }
  if (set !== state.set || kind !== state.kind) return; // switched again while loading
  applyFilter();
}

async function setDataset(key) {
  state.set = sets[key];
  state.list = [];
  layout();
  $('#cache').value = key;
  $('#title').textContent = state.set.title;
  document.title = state.set.title;
  await setKind(state.kind);
}

$('#cache').addEventListener('change', async () => {
  const key = $('#cache').value;
  history.replaceState(null, '', location.pathname + (key === 'osrs' ? '' : '#' + key));
  await setDataset(key);
});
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

// Links look like #npc/1 (OSRS), #rs736/loc/5 or just #rs2013.
(async function init() {
  const m = location.hash.match(/^#(?:(osrs|rs736|rs2013)\/?)?(?:(npc|loc)\/(\d+))?$/) || [];
  const [, key = 'osrs', kind = 'npc', id] = m;
  state.kind = kind;
  await setDataset(key);
  if (id !== undefined) {
    const it = state.set.data[kind]?.find((x) => x.id === +id);
    if (it) openItem(it);
  }
})();
