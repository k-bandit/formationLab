// Formation Lab — Three.js front end: top-down pitch, players, roster/subs UI, live sim, formation testing.
import * as THREE from 'three';
import {
  createTeam, FORMATIONS, setFormation, substitute, byId, overall, fitFactor, teamOverall, autoAssign, ATTRS,
} from './data.js';
import { Match, PITCH, simulate } from './sim.js';

const { L, W, HL, HW, GOAL_HALF } = PITCH;
const DT = 0.1;                     // fixed sim step (seconds), same for live and batch runs

// ---------------------------------------------------------------- teams
const teams = [
  createTeam({
    name: 'Boston Blue', short: 'BOS', color: '#3b82f6', seed: 11, quality: 74, formation: '4-3-3',
    staff: [{ role: 'Manager', name: 'Khalil Lechheb' }, { role: 'Head Coach', name: 'Rayane Zaki' },
      { role: 'Assistant Coach', name: 'Dana Whitlock' }, { role: 'GK Coach', name: 'Pavel Orlov' }],
  }),
  createTeam({
    name: 'Harbor Red', short: 'HAR', color: '#e4572e', seed: 22, quality: 72, formation: '4-4-2',
    staff: [{ role: 'Manager', name: 'Gus Ferreira' }, { role: 'Head Coach', name: 'Imani Brooks' },
      { role: 'Assistant Coach', name: 'Leon Achterberg' }, { role: 'GK Coach', name: 'Sven Dahl' }],
  }),
];
const GK_COLORS = ['#f5d90a', '#a855f7'];

// ---------------------------------------------------------------- state
let match;
let running = false;
let speed = 10;
let acc = 0;
let selected = null;               // { team, id }
let activeTab = 0;
let dragging = null;
let seenEvents = 0;
let matchSeed = 1;

// ---------------------------------------------------------------- three setup
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0d1f17');

const camera = new THREE.OrthographicCamera(-60, 60, 40, -40, 0.1, 200);
camera.position.set(0, 100, 0);
camera.up.set(0, 0, -1);           // screen up = -z, home attacks to the right (+x)
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight('#ffffff', '#335533', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 1.2);
sun.position.set(-20, 60, 30);
scene.add(sun);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const viewW = L + 12, viewH = W + 12, aspect = w / h;
  let hw, hh;
  if (aspect > viewW / viewH) { hh = viewH / 2; hw = hh * aspect; } else { hw = viewW / 2; hh = hw / aspect; }
  Object.assign(camera, { left: -hw, right: hw, top: hh, bottom: -hh });
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- pitch
function flat(geo, color, y, opts = {}) {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, ...opts }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  scene.add(m);
  return m;
}
function buildPitch() {
  flat(new THREE.PlaneGeometry(L + 20, W + 16), '#1d5a36', -0.02);
  const n = 14, sw = L / n;
  for (let i = 0; i < n; i++) {
    const s = flat(new THREE.PlaneGeometry(sw, W), i % 2 ? '#2e8b4f' : '#2a8048', 0);
    s.position.x = -HL + sw * (i + 0.5);
  }
  const LW_ = 0.22, white = '#f1f5ee', y = 0.02;
  const line = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const m = flat(new THREE.PlaneGeometry(len + LW_, LW_), white, y);
    m.position.x = (x1 + x2) / 2; m.position.z = (z1 + z2) / 2;
    m.rotation.z = -Math.atan2(z2 - z1, x2 - x1);
  };
  const rect = (x1, z1, x2, z2) => { line(x1, z1, x2, z1); line(x2, z1, x2, z2); line(x2, z2, x1, z2); line(x1, z2, x1, z1); };
  rect(-HL, -HW, HL, HW);
  line(0, -HW, 0, HW);
  flat(new THREE.RingGeometry(9.15 - LW_ / 2, 9.15 + LW_ / 2, 64), white, y);
  flat(new THREE.CircleGeometry(0.35, 16), white, y);
  const arcA = Math.acos(5.5 / 9.15);
  for (const s of [-1, 1]) {
    rect(s * HL, -20.16, s * (HL - 16.5), 20.16);                 // penalty box
    rect(s * HL, -9.16, s * (HL - 5.5), 9.16);                    // six-yard box
    const spot = flat(new THREE.CircleGeometry(0.3, 16), white, y);
    spot.position.x = s * (HL - 11);
    const arc = flat(new THREE.RingGeometry(9.15 - LW_ / 2, 9.15 + LW_ / 2, 48, 1,
      s > 0 ? Math.PI - arcA : -arcA, arcA * 2), white, y);
    arc.position.x = s * (HL - 11);
    const net = flat(new THREE.PlaneGeometry(2, GOAL_HALF * 2), '#ffffff', y, { transparent: true, opacity: 0.25 });
    net.position.x = s * (HL + 1);
    rect(s * HL, -GOAL_HALF, s * (HL + 2), GOAL_HALF);
  }
}
buildPitch();

// ---------------------------------------------------------------- player + ball meshes
const labelCache = new Map();
function labelTexture(num, dark) {
  const key = `${num}-${dark}`;
  if (labelCache.has(key)) return labelCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = dark ? '#111' : '#fff';
  g.font = 'bold 72px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  labelCache.set(key, t);
  return t;
}

const discGeo = new THREE.CylinderGeometry(1.3, 1.3, 0.5, 32);
const labelGeo = new THREE.PlaneGeometry(2.2, 2.2);
const meshes = new Map();           // key `${team}-${slot}` -> group
function playerMesh(p) {
  const key = `${p.team}-${p.slot}`;
  let g = meshes.get(key);
  if (!g) {
    g = new THREE.Group();
    const disc = new THREE.Mesh(discGeo, new THREE.MeshLambertMaterial());
    disc.position.y = 0.25;
    const label = new THREE.Mesh(labelGeo, new THREE.MeshBasicMaterial({ transparent: true }));
    label.rotation.x = -Math.PI / 2;
    label.position.y = 0.52;
    g.add(disc, label);
    g.userData = { disc, label };
    scene.add(g);
    meshes.set(key, g);
  }
  const isGK = p.group === 'GK';
  const color = isGK ? GK_COLORS[p.team] : teams[p.team].color;
  g.userData.disc.material.color.set(color);
  g.userData.label.material.map = labelTexture(p.number, isGK && p.team === 0);
  g.userData.label.material.needsUpdate = true;
  return g;
}

const ball = new THREE.Mesh(new THREE.SphereGeometry(0.6, 20, 14), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
ball.position.y = 0.8;
scene.add(ball);
const selRing = flat(new THREE.RingGeometry(1.7, 2.1, 40), '#ffe14d', 0.06);
selRing.visible = false;
const ownerRing = flat(new THREE.RingGeometry(1.45, 1.65, 40), '#ffffff', 0.05, { transparent: true, opacity: 0.8 });

// ---------------------------------------------------------------- match lifecycle
function newMatch() {
  match = new Match(teams[0], teams[1], { seed: matchSeed++ });
  for (const p of match.players) { p.px = p.x; p.pz = p.z; playerMesh(p); }
  match.ball.px = match.ball.x; match.ball.pz = match.ball.z;
  seenEvents = 0;
  acc = 0;
  document.getElementById('feed').innerHTML = '';
  setRunning(false);
  updateHUD();
}

function setRunning(on) {
  running = on;
  document.getElementById('play').textContent = on ? '❚❚ Pause' : '▶ Play';
  document.getElementById('hint').style.display = match.t === 0 && !on ? '' : 'none';
}

function stepSim(realDt) {
  if (!running || match.finished) return;
  acc += realDt * speed;
  let steps = 0;
  while (acc >= DT && steps < 600) {
    for (const p of match.players) { p.px = p.x; p.pz = p.z; }
    match.ball.px = match.ball.x; match.ball.pz = match.ball.z;
    match.step(DT);
    acc -= DT; steps++;
    if (match.finished) { setRunning(false); break; }
  }
}

function syncScene() {
  const a = running ? Math.min(acc / DT, 1) : 1;      // interpolate between sim steps
  const lerp = (p, c) => p + (c - p) * a;
  for (const p of match.players) {
    const g = meshes.get(`${p.team}-${p.slot}`);
    g.position.set(lerp(p.px, p.x), 0, lerp(p.pz, p.z));
  }
  const b = match.ball;
  ball.position.x = lerp(b.px, b.x); ball.position.z = lerp(b.pz, b.z);
  if (b.owner) {
    ownerRing.visible = true;
    ownerRing.position.x = meshes.get(`${b.owner.team}-${b.owner.slot}`).position.x;
    ownerRing.position.z = meshes.get(`${b.owner.team}-${b.owner.slot}`).position.z;
  } else ownerRing.visible = false;
  const sp = selected && match.players.find((p) => p.team === selected.team && p.id === selected.id);
  selRing.visible = !!sp;
  if (sp) {
    const g = meshes.get(`${sp.team}-${sp.slot}`);
    selRing.position.x = g.position.x; selRing.position.z = g.position.z;
  }
}

// ---------------------------------------------------------------- HUD
const $ = (id) => document.getElementById(id);
function fmtClock(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function updateHUD() {
  $('score').textContent = `${match.score[0]} – ${match.score[1]}`;
  $('clock').textContent = match.finished ? 'FT' : fmtClock(match.t);
  const [h, a] = match.stats;
  const possT = h.poss + a.poss || 1;
  const pct = (d, n) => (n ? Math.round((100 * d) / n) : 0);
  $('stats').innerHTML = `
    <tr><th></th><th>${teams[0].short}</th><th>${teams[1].short}</th></tr>
    <tr><td>Possession</td><td>${pct(h.poss, possT)}%</td><td>${pct(a.poss, possT)}%</td></tr>
    <tr><td>Shots (on target)</td><td>${h.shots} (${h.onTarget})</td><td>${a.shots} (${a.onTarget})</td></tr>
    <tr><td>Pass accuracy</td><td>${pct(h.passesDone, h.passes)}%</td><td>${pct(a.passesDone, a.passes)}%</td></tr>
    <tr><td>Tackles</td><td>${h.tackles}</td><td>${a.tackles}</td></tr>`;
  while (seenEvents < match.events.length) {
    const e = match.events[seenEvents++];
    const d = document.createElement('div');
    d.textContent = `${fmtClock(e.t)}  ${e.team !== undefined ? teams[e.team].short + ' · ' : ''}${e.text}`;
    if (e.team !== undefined) d.style.borderLeft = `4px solid ${teams[e.team].color}`;
    $('feed').prepend(d);
    setTimeout(() => d.remove(), 6000);
  }
}

// ---------------------------------------------------------------- roster UI
function renderFormSelects() {
  teams.forEach((t, i) => {
    const sel = $(i === 0 ? 'home-form' : 'away-form');
    const opts = Object.keys(FORMATIONS).map((k) => `<option ${k === t.formation && !t.edited ? 'selected' : ''}>${k}</option>`);
    if (t.edited) opts.push(`<option value="__custom" selected>${t.formation} (custom)</option>`);
    sel.innerHTML = opts.join('');
    $(i === 0 ? 'home-label' : 'away-label').textContent = `${t.short} (home)`.replace('(home)', i === 0 ? '(home →)' : '(← away)');
  });
}

function renderRoster() {
  const t = teams[activeTab];
  document.querySelectorAll('.tab').forEach((b) => {
    b.textContent = teams[+b.dataset.team].name;
    b.classList.toggle('active', +b.dataset.team === activeTab);
  });
  $('team-ovr').innerHTML = `<span class="muted">Team overall (XI in position): <b>${teamOverall(t)}</b></span>`;
  const isSel = (id) => selected && selected.team === activeTab && selected.id === id;
  $('starters').innerHTML = t.lineup.map((id, slot) => {
    const p = byId(t, id), role = t.spots[slot][0], fit = fitFactor(p, role);
    return `<tr data-id="${id}" class="${isSel(id) ? 'sel' : ''}"><td class="pos">${role}</td><td class="num">${p.number}</td>
      <td>${p.name}${p.pos !== role ? ` <span class="muted">(${p.pos})</span>` : ''}</td>
      <td class="ovr ${fit < 1 ? 'low' : ''}">${overall(p, role)}</td></tr>`;
  }).join('');
  $('bench').innerHTML = t.bench.map((id) => {
    const p = byId(t, id);
    return `<tr data-id="${id}" class="${isSel(id) ? 'sel' : ''}"><td class="pos">${p.pos}</td><td class="num">${p.number}</td>
      <td>${p.name}</td><td class="ovr">${overall(p)}</td></tr>`;
  }).join('');
  $('staff').innerHTML = t.staff.map((s) => `<tr><td>${s.role}</td><td>${s.name}</td></tr>`).join('');
  renderPlayerCard();
}

function renderPlayerCard() {
  const card = $('player-card');
  if (!selected) { card.hidden = true; return; }
  const t = teams[selected.team], p = byId(t, selected.id);
  const slot = t.lineup.indexOf(p.id);
  const role = slot >= 0 ? t.spots[slot][0] : null;
  card.hidden = false;
  $('pc-name').textContent = `#${p.number} ${p.name}`;
  $('pc-meta').innerHTML = `<p class="muted">${t.name} · natural ${p.pos} · OVR ${overall(p)}${role
    ? ` · playing ${role} → <b>${overall(p, role)}</b>` : ' · on the bench'}</p>`;
  $('pc-attrs').innerHTML = ATTRS.map((k) => `<div class="attr"><span>${k}</span>
    <div class="bar"><div style="width:${p.attrs[k]}%"></div></div><span>${p.attrs[k]}</span></div>`).join('');
}

function select(team, id) {
  selected = { team, id };
  activeTab = team;
  renderRoster();
}

$('starters').addEventListener('click', (e) => {
  const tr = e.target.closest('tr'); if (tr) select(activeTab, tr.dataset.id);
});
$('bench').addEventListener('click', (e) => {
  const tr = e.target.closest('tr'); if (!tr) return;
  const t = teams[activeTab], benchId = tr.dataset.id;
  const slot = selected && selected.team === activeTab ? t.lineup.indexOf(selected.id) : -1;
  if (slot < 0) { select(activeTab, benchId); return; }
  substitute(t, slot, benchId);
  if (match.t === 0) newMatch();
  else match.substitute(activeTab, slot, byId(t, benchId));
  for (const p of match.players) playerMesh(p);
  select(activeTab, benchId);
});
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  activeTab = +b.dataset.team; renderRoster(); $('results').innerHTML = '';
}));

['home-form', 'away-form'].forEach((id, i) => $(id).addEventListener('change', (e) => {
  if (e.target.value === '__custom') return;
  setFormation(teams[i], e.target.value);
  teams[i].edited = false;
  newMatch(); renderFormSelects(); renderRoster();
}));

// ---------------------------------------------------------------- controls
$('play').addEventListener('click', () => {
  if (match.finished) newMatch();
  setRunning(!running);
});
$('reset').addEventListener('click', () => newMatch());
$('speed').addEventListener('input', (e) => { speed = +e.target.value; $('speed-val').textContent = `${speed}×`; });

// ---------------------------------------------------------------- picking + dragging
const raycaster = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function worldPoint(e) {
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const pt = new THREE.Vector3();
  return raycaster.ray.intersectPlane(ground, pt) ? pt : null;
}
function playerAt(pt) {
  let best = null, bd = 2.4;
  for (const p of match.players) {
    const g = meshes.get(`${p.team}-${p.slot}`);
    const d = Math.hypot(g.position.x - pt.x, g.position.z - pt.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
canvas.addEventListener('pointerdown', (e) => {
  const pt = worldPoint(e); if (!pt) return;
  const p = playerAt(pt);
  if (!p) return;
  select(p.team, p.id);
  if (match.t === 0 && !running) { dragging = p; canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener('pointermove', (e) => {
  const pt = worldPoint(e); if (!pt) return;
  if (!dragging) { canvas.style.cursor = playerAt(pt) ? 'pointer' : 'default'; return; }
  const p = dragging;
  p.x = p.px = Math.max(-HL, Math.min(HL, pt.x));
  p.z = p.pz = Math.max(-HW, Math.min(HW, pt.z));
  // write back into the team's formation spots (team frame: depth 0..1, lateral -1..1)
  const t = teams[p.team];
  const d = (p.dir * p.x + HL) / L, w = (p.dir * p.z) / (HW * 0.85);
  t.spots[p.slot][1] = Math.max(0.02, Math.min(0.95, d));
  t.spots[p.slot][2] = Math.max(-1.15, Math.min(1.15, w));
  t.edited = true;
});
canvas.addEventListener('pointerup', () => {
  if (!dragging) return;
  dragging = null;
  newMatch(); renderFormSelects(); renderRoster();
});

// ---------------------------------------------------------------- formation testing
const sleep = () => new Promise((r) => setTimeout(r, 0));
$('run-test').addEventListener('click', async () => {
  const btn = $('run-test');
  btn.disabled = true;
  const ti = activeTab, me = teams[ti], opp = teams[1 - ti];
  const n = +$('n-matches').value;
  const variants = Object.keys(FORMATIONS).map((k) => ({
    label: k, key: k,
    team: { ...me, formation: k, spots: FORMATIONS[k].map((s) => [...s]), lineup: autoAssign(me, me.lineup, k) },
  }));
  if (me.edited) variants.unshift({ label: `${me.formation} (custom)`, key: null, team: { ...me, spots: me.spots.map((s) => [...s]) } });
  const total = variants.length * n;
  let done = 0;
  const rows = [];
  for (const v of variants) {
    const r = { ...v, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    for (let i = 0; i < n; i++) {
      const m = ti === 0 ? simulate(v.team, opp, { seed: 5000 + i, dt: DT }) : simulate(opp, v.team, { seed: 5000 + i, dt: DT });
      const gf = m.score[ti], ga = m.score[1 - ti];
      r.gf += gf; r.ga += ga;
      if (gf > ga) r.w++; else if (gf === ga) r.d++; else r.l++;
      done++;
      $('progress').style.width = `${(100 * done) / total}%`;
      await sleep();
    }
    r.ppg = (3 * r.w + r.d) / n;
    rows.push(r);
  }
  rows.sort((a, b) => b.ppg - a.ppg || (b.gf - b.ga) - (a.gf - a.ga));
  $('results').innerHTML = `<tr><th>${me.short} vs ${opp.short} (${opp.edited ? 'custom' : opp.formation})</th><th>W-D-L</th><th>GF</th><th>GA</th><th>Pts/G</th></tr>`
    + rows.map((r, i) => `<tr class="${i === 0 ? 'best' : ''}" data-key="${r.key ?? ''}" title="Click to use this formation">
      <td>${r.label}</td><td>${r.w}-${r.d}-${r.l}</td><td>${(r.gf / n).toFixed(1)}</td><td>${(r.ga / n).toFixed(1)}</td><td>${r.ppg.toFixed(2)}</td></tr>`).join('');
  $('progress').style.width = '0';
  btn.disabled = false;
});
$('results').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-key]');
  if (!tr || !tr.dataset.key) return;
  const t = teams[activeTab];
  setFormation(t, tr.dataset.key); t.edited = false;
  newMatch(); renderFormSelects(); renderRoster();
});

// ---------------------------------------------------------------- boot
$('home-name').textContent = teams[0].name;
$('away-name').textContent = teams[1].name;
$('home-name').style.color = teams[0].color;
$('away-name').style.color = teams[1].color;
resize();
newMatch();
renderFormSelects();
renderRoster();

let last = performance.now();
let hudTimer = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  stepSim(dt);
  syncScene();
  hudTimer += dt;
  if (hudTimer > 0.15) { hudTimer = 0; updateHUD(); }
  renderer.render(scene, camera);
});

// expose for debugging in the console
window.FL = { teams, get match() { return match; }, THREE };
