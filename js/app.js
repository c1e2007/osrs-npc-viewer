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
  sets[key] = { ...cfg, key, data: {}, textures: null, cache: new Map(), combat: null };
}

const state = { set: sets.osrs, kind: 'npc', type: '', list: [] }; // type: which effects tab
const tabType = (effectType) => (effectType === 'projectile' || effectType === 'ground' ? effectType : 'rest');
const $ = (s) => document.querySelector(s);
const grid = $('#grid'), spacer = $('#spacer'), scroller = $('#scroller');

// ---------- data ----------
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  return res.json();
}

const KIND_WORD = { npc: 'NPC', loc: 'Object', fx: 'Effect' };
const FX_WORD = { ground: 'Ground / area', projectile: 'Projectile', impact: 'Impact', other: 'Other' };
const pretty = (n) => n.charAt(0) + n.slice(1).toLowerCase().replace(/_/g, ' ');

async function loadCombat(set) {
  if (!set.combat) {
    const c = await getJson(`${set.base}/combat.json`);
    set.combat = { fms: new Set(c.fms), seqs: c.seqs };
  }
  return set.combat;
}

async function loadKind(set, kind) {
  set.textures = set.textures || await getJson(`${set.base}/textures.json`);
  if (kind === 'npc') await loadCombat(set);
  if (set.data[kind]) return set.data[kind];
  $('#status').textContent = 'Loading…';
  if (kind === 'fx') {
    const rows = await getJson(`${set.base}/fx/fx.json`);
    set.data.fx = rows.map((r, i) => ({
      set, kind, thumb: i, id: r[0], models: [r[1]], anim: r[2], sx: r[3], sy: r[4], sz: r[3], rot: r[5], recolor: r[6], retexture: r[7],
      lowest: r[11], type: r[12], name: r[13] ? pretty(r[13]) : `Effect ${r[0]}`, combat: -1, fm: r[2] >= 0 ? 0 : -1, anims: [],
    }));
    return set.data.fx;
  }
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
  const combatOnly = state.kind === 'npc' && $('#combatonly').checked;
  const type = state.kind === 'fx' ? state.type : '';
  let list = items.filter((it) => (!q || it.name.toLowerCase().includes(q) || String(it.id) === q) && (!animOnly || it.fm >= 0)
    && (!combatOnly || (it.combat > 0 && state.set.combat.fms.has(it.fm))) && (!type || tabType(it.type) === type));
  const sort = $('#sort').value;
  if (sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  else if (sort === 'combat') list = list.slice().sort((a, b) => b.combat - a.combat || a.name.localeCompare(b.name));
  state.list = list;
  const word = state.kind === 'fx' ? { projectile: 'projectiles', ground: 'ground & area effects', rest: 'other effects' }[type] : `${KIND_WORD[state.kind]}s`;
  $('#status').textContent = `${list.length.toLocaleString()} ${word}`;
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
  const dir = it.kind === 'fx' ? `${it.set.base}/fx/thumbs/fx` : `${it.set.base}/thumbs/${it.kind}`;
  const type = it.kind === 'fx' && it.type !== 'other' ? `<span class="lvl">${FX_WORD[it.type]}</span>` : '';
  return `<div class="thumb" style="background-image:url(${dir}/${sheet}.webp);background-position:${bx}px ${by}px"></div>` +
    `<div class="name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div><div class="meta">#${it.id} ${lvl}${type}${anim}</div>`;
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
const cached = (set, url, load) => {
  if (!set.cache.has(url)) set.cache.set(url, load(url).catch((e) => { set.cache.delete(url); throw e; }));
  return set.cache.get(url);
};
// Effects keep their models and animations in their own folder.
const dirOf = (it) => (it.kind === 'fx' ? `${it.set.base}/fx` : it.set.base);
const getModel = (it, id) => cached(it.set, `${dirOf(it)}/m/${id}.bin`, (u) => fetchGz(u).then(parseModel)).catch(() => null);
const getFrames = (it, a) => cached(it.set, `${dirOf(it)}/fr/${a}.bin`, (u) => fetchGz(u).then((dv) => parseFrames(dv, it.set.rs)));
const getFm = (it, id) => cached(it.set, `${dirOf(it)}/fm/${id}.json`, getJson);

const NOTHING_TO_SEE = 'Nothing visible to draw: this one probably relies on particle effects, which the viewer can\'t show.';
const itemHash = (set, kind, id) => `${set.key === 'osrs' ? '' : set.key + '/'}${kind}/${id}`;

let current = null, playToken = 0;
async function openItem(it) {
  current = it;
  playToken++;
  history.replaceState(null, '', '#' + itemHash(it.set, it.kind, it.id));
  $('#modal').hidden = false;
  $('#m-title').textContent = it.name;
  $('#m-sub').textContent = `${KIND_WORD[it.kind]} #${it.id}` + (it.combat > 0 ? ` · combat ${it.combat}` : '') + ` · models ${it.models.join(', ')}`;
  for (const id of ['#own', '#others', '#combat']) $(id).innerHTML = '';
  $('#others-filter').value = ''; $('#combat-filter').value = ''; $('#anim-note').textContent = '';
  const combatOnly = it.kind === 'npc' && $('#combatonly').checked;
  $('#fx-info').hidden = it.kind !== 'fx';
  $('#combat-sec').hidden = !combatOnly;
  $('#normal-sec').hidden = combatOnly || it.kind === 'fx';
  const at = state.list.indexOf(it);
  $('#position').textContent = at < 0 ? '' : `${(at + 1).toLocaleString()} of ${state.list.length.toLocaleString()}`;
  $('#prev').disabled = at <= 0;
  $('#next').disabled = at < 0 || at >= state.list.length - 1;
  if (!viewer) viewer = new Viewer($('#view'));
  viewer.resize();
  viewer.clear();
  viewer.textures = it.set.textures;
  viewer.rs = it.set.rs;
  const parts = (await Promise.all(it.models.map((id) => getModel(it, id)))).filter(Boolean);
  if (current !== it) return;
  if (!parts.length) { $('#anim-note').textContent = 'Model could not be loaded.'; return; }
  const model = mergeModels(parts, it.recolor, it.retexture, it.sx, it.sy, it.sz);
  const floor = it.kind === 'fx';
  viewer.setModel(model, floor ? { floor: Math.min(0, it.lowest), turn: it.rot } : {});
  if (it.kind === 'fx') await showEffect(it);
  else if (combatOnly) await buildCombatList(it);
  else await buildAnimLists(it);
}

function step(by) {
  if (!current) return;
  const at = state.list.indexOf(current);
  const to = state.list[at + by];
  if (at >= 0 && to) openItem(to);
}

function animButton(it, sid, seq, label, parent) {
  const b = document.createElement('button');
  b.textContent = label;
  b.className = 'animbtn';
  b.onclick = () => playSeq(it, sid, seq, b);
  parent.appendChild(b);
  return b;
}

async function showEffect(it) {
  const info = $('#fx-info');
  info.textContent = `${FX_WORD[it.type]} effect. One floor square is one game tile. Use the arrow keys to step through the list.`;
  if (it.anim < 0) { $('#anim-note').textContent = viewer.hasVisible() ? 'This effect has no animation.' : NOTHING_TO_SEE; return; }
  const seqs = await cached(it.set, `${it.set.base}/fx/seq.json`, getJson);
  if (current !== it) return;
  if (!seqs[it.anim]) { $('#anim-note').textContent = 'This effect uses the newer animation system, which the viewer can\'t play yet.'; return; }
  await playSeq(it, it.anim, seqs[it.anim], null, true);
}

async function buildCombatList(it) {
  const combat = await loadCombat(it.set);
  if (current !== it) return;
  if (it.fm < 0 || !combat.fms.has(it.fm)) { $('#anim-note').textContent = 'No combat animations for this one.'; return; }
  const list = await cached(it.set, `${it.set.base}/anims/${it.fm}.json`, getJson);
  if (current !== it) return;
  const found = Object.keys(list).map(Number).filter((sid) => combat.seqs[sid]);
  let first = null;
  for (const [kind, title] of [['attack', 'Attacks'], ['defend', 'Blocks and hits'], ['death', 'Deaths']]) {
    const sids = found.filter((s) => combat.seqs[s][1] === kind)
      .sort((a, b) => !combat.seqs[a][0] - !combat.seqs[b][0] || a - b);
    if (!sids.length) continue;
    const h = document.createElement('h3'), box = document.createElement('div');
    h.textContent = `${title} (${sids.length})`;
    box.className = 'anims';
    $('#combat').append(h, box);
    for (const sid of sids) {
      const name = combat.seqs[sid][0];
      const label = name ? `${pretty(name)} (${sid})` : `Likely ${kind === 'defend' ? 'block' : kind} (${sid})`;
      const btn = animButton(it, sid, list[sid], label, box);
      first = first || btn;
    }
  }
  if (first) first.click();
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
  const list = await cached(it.set, `${it.set.base}/anims/${it.fm}.json`, getJson);
  if (current !== it) return;
  const ownIds = new Set();
  let firstBtn = null;
  it.anims.forEach((sid, i) => {
    if (sid < 0 || ownIds.has(sid) || !list[sid]) return;
    ownIds.add(sid);
    const b = animButton(it, sid, list[sid], `${it.kind === 'npc' ? NPC_ANIM_NAMES[i] : 'Idle'} (${sid})`, own);
    firstBtn = firstBtn || b;
  });
  const rest = Object.keys(list).map(Number).filter((s) => !ownIds.has(s)).sort((a, b) => a - b);
  $('#others-count').textContent = rest.length;
  for (const sid of rest) animButton(it, sid, list[sid], `Animation ${sid}`, others);
  if (firstBtn) firstBtn.click();
}

async function playSeq(it, sid, seq, btn, fit = false) {
  const token = ++playToken;
  document.querySelectorAll('.animbtn.on').forEach((b) => b.classList.remove('on'));
  if (btn) btn.classList.add('on');
  const [frameIds, lengths] = seq;
  const archives = [...new Set(frameIds.map((f) => f >>> 16))];
  const loaded = await Promise.all(archives.map((n) => getFrames(it, n).catch(() => null)));
  const byArchive = new Map(archives.map((a, i) => [a, loaded[i]]));
  const frames = [];
  for (let i = 0; i < frameIds.length; i++) {
    const fr = byArchive.get(frameIds[i] >>> 16)?.get(frameIds[i] & 0xFFFF);
    if (!fr) continue;
    frames.push({ frame: fr, fmId: fr.fm, len: lengths[i] });
  }
  const fms = await Promise.all([...new Set(frames.map((f) => f.fmId))].map(async (id) => [id, await getFm(it, id)]));
  const fmMap = new Map(fms);
  frames.forEach((f) => { f.fm = fmMap.get(f.fmId); });
  if (token !== playToken || current !== it) return;
  const seen = viewer.play({ frames }, fit);
  $('#anim-note').textContent = seen ? `Playing animation ${sid} · ${frames.length} frames` : NOTHING_TO_SEE;
}

function closeModal() {
  playToken++;
  $('#modal').hidden = true;
  if (viewer) viewer.clear();
  current = null;
  history.replaceState(null, '', location.pathname + (state.set.key === 'osrs' ? '' : '#' + state.set.key));
}

// ---------- ui wiring ----------
async function setKind(kind, type = state.type) {
  state.kind = kind;
  state.type = kind === 'fx' ? type || 'projectile' : '';
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.kind === kind && (t.dataset.type || '') === state.type));
  $('#sort option[value=combat]').hidden = kind !== 'npc';
  $('#combatonly-label').hidden = kind !== 'npc';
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
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setKind(t.dataset.kind, t.dataset.type)));
let ft;
$('#filter').addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(applyFilter, 150); });
$('#sort').addEventListener('change', applyFilter);
$('#animonly').addEventListener('change', applyFilter);
$('#combatonly').addEventListener('change', applyFilter);
$('#prev').addEventListener('click', () => step(-1));
$('#next').addEventListener('click', () => step(1));
$('#combat-filter').addEventListener('input', () => {
  const q = $('#combat-filter').value.trim().toLowerCase();
  document.querySelectorAll('#combat .animbtn').forEach((b) => { b.hidden = q && !b.textContent.toLowerCase().includes(q); });
});
$('#close').addEventListener('click', closeModal);
$('#others-filter').addEventListener('input', () => {
  const q = $('#others-filter').value.trim();
  document.querySelectorAll('#others .animbtn').forEach((b) => { b.hidden = q && !b.textContent.includes(q); });
});
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => {
  if ($('#modal').hidden) return;
  if (e.key === 'Escape') closeModal();
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
});
$('#pause').addEventListener('click', () => { if (!viewer) return; viewer.paused = !viewer.paused; $('#pause').textContent = viewer.paused ? 'Play' : 'Pause'; });
$('#speed').addEventListener('input', () => { if (viewer) viewer.speed = +$('#speed').value; $('#speed-val').textContent = $('#speed').value + 'x'; });
$('#stop').addEventListener('click', () => { if (viewer) viewer.stop(); document.querySelectorAll('.animbtn.on').forEach((b) => b.classList.remove('on')); $('#anim-note').textContent = ''; });

// Links look like #npc/1 (OSRS), #rs736/loc/5, #rs2013/fx/9 or just #rs2013.
(async function init() {
  const m = location.hash.match(/^#(?:(osrs|rs736|rs2013)\/?)?(?:(npc|loc|fx)\/(\d+))?$/) || [];
  const [, key = 'osrs', kind = 'npc', id] = m;
  state.kind = kind;
  await setDataset(key);
  if (id !== undefined) {
    const it = state.set.data[kind]?.find((x) => x.id === +id);
    if (it && kind === 'fx') await setKind('fx', tabType(it.type)); // so the right tab is behind it
    if (it) openItem(it);
  }
})();
