import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PROBLEMS } from './problems.js';
import { WIRE_COLORS, SOCKET_OF, DEVICE_OF, DEVICE_INFO, FIELD_DEV, socketGeometry, BOX_SIZE } from './devices.js';
import { CircuitSim, buildReference, compareFunction, structuralCheck, netDiff, nodeOf, devOf, familyOf, isPanelPin, UF, boxOfField } from './circuit.js';
import { PanelRouter } from './router.js';
import * as MD from './models.js';
import { initInfo, renderInfo, showModal, toast, setHint, beep, Buzzer, diagramHtml } from './ui.js';

const PZ = MD.PZ;
const STAGES = [
  { id: 'place', name: '기구 부착', view: 'panel', coach: '제어판에 소켓·단자대·차단기·퓨즈홀더를 치수대로 붙여요. 부품은 아직 꽂지 않아요.' },
  { id: 'main', name: '주회로 배선', view: 'panel', coach: '2.5㎟ 갈·흑·회와 녹황 보호도체로 주회로를 이어요. 소켓에 먼저 배선해요.' },
  { id: 'ctrl', name: '보조회로 배선', view: 'panel', coach: '황색 1.5㎟로 제어회로를 이어요. 한 단자에 2가닥까지만요.' },
  { id: 'check', name: '점검·벨테스트', view: 'panel', coach: '두 단자를 눌러 도통을 확인하고, 자동 채점으로 오류를 잡아내요.' },
  { id: 'pipe', name: '배관', view: 'board', coach: '작업판에 박스를 붙이고 PE·CD·케이블을 도면대로 배관해요. 새들과 커넥터도 챙겨요.' },
  { id: 'field', name: '입선·결선', view: 'board', coach: 'TB5/TB6 바깥 나사에서 작업판 기구까지 전선을 입선해요.' },
  { id: 'assemble', name: '부품 조립', view: 'panel', coach: '이제 소켓에 전자접촉기·릴레이·타이머 같은 부품을 꽂아요.' },
  { id: 'run', name: '동작 시험', view: 'run', coach: 'MCCB를 올리고 스위치를 조작해 동작사항대로 도는지 확인해요.' },
];

// ───────────────────────── 상태 ─────────────────────────
const S = {
  p: null, ref: null, family: 'A', stage: 'place',
  placed: {}, pwires: [], fwires: [], boxes: {}, conduits: [], inserted: {},
  tool: null, carry: null, sel: null, wireStart: null, color: 'brown', guide: true,
  routeMode: localStorage.getItem('sew-route') || 'auto', via: [],
  undo: [], seq: 1, sim: null, tester: null, hintWire: null, done: {},
};
window.S = S;
window.__dbg = { layers: () => ({ levels: [...wireLevel.values()].reduce((m, v) => ((m[v] = (m[v] || 0) + 1), m), {}), hops: [...wireHops.values()].reduce((n, h) => n + h.length, 0), maxHop: Math.max(0, ...[...wireHops.values()].flat().map((h) => h.h)) }), bends: () => G.wires.children.map((m) => m.userData.id + ':' + m.userData.bendKey), refreshBends: () => refreshBends(), look: (x, y, d) => { S.camAnim = null; controls.target.set(x, y, 20); camera.position.set(x, y - d * 0.25, d); controls.update(); }, motor: (tb) => { const m = G.motors.children.find((o) => o.userData.tb === tb); return [m.position.x, m.position.y]; }, fwDist: (id, x, y) => { const m = G.fwires.children.find((o) => o.userData.id === id); const p = m.geometry.attributes.position; let best = 1e9; for (let i = 0; i < p.count; i++) best = Math.min(best, Math.hypot(p.getX(i) - x, p.getY(i) - y)); return Math.round(best * 10) / 10; }, fwEnd: (id) => { const m = G.fwires.children.find((o) => o.userData.id === id); m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; return [Math.round(b.min.x), Math.round(b.max.x), Math.round(b.min.y), Math.round(b.max.y)]; }, resetFw: () => { fwLast = 0; }, conns: () => S.conduits.map((c) => `${c.from}>${c.to}:${c.conn?.from ? 1 : 0}${c.conn?.to ? 1 : 0}`).join(' '), saddles: (id) => S.conduits.find((c) => c.id === id).saddles.slice(), cpts: (id) => S.conduits.find((c) => c.id === id)._pts, hitDeep: (xy) => hitTest({ clientX: xy[0], clientY: xy[1] }, true), fauto: (id) => fieldAuto.get(id), hit: (xy) => hitTest({ clientX: xy[0], clientY: xy[1] }), sync: () => { camera.updateMatrixWorld(); scene.updateMatrixWorld(true); }, handles: () => G.handles.children.map((m) => ({ t: m.userData.type, half: m.userData.half, horiz: m.userData.horiz, i: m.userData.i, k: m.userData.k, horiz: m.userData.horiz, x: m.position.x, y: m.position.y })), wireMid: (id) => { const p = wirePath(S.pwires.find((w) => w.id === id)); const i = Math.floor(p.length / 2) - 1; return [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2]; }, xy: (x, y, z = 0) => { const v = new THREE.Vector3(x, y, z).project(camera); const r = canvas.getBoundingClientRect(); return [Math.round(r.left + (v.x + 1) / 2 * r.width), Math.round(r.top + (1 - v.y) / 2 * r.height)]; }, toScreen: (sid) => { const p = screwPos(sid); const v = new THREE.Vector3(p.x, p.y, p.z).project(camera); const r = canvas.getBoundingClientRect(); return [Math.round(r.left + (v.x + 1) / 2 * r.width), Math.round(r.top + (1 - v.y) / 2 * r.height)]; } };

const $ = (q) => document.querySelector(q);
const el = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); Object.assign(e, attrs); if (html) e.innerHTML = html; return e; };

// ───────────────────────── three 기본 ─────────────────────────
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf3ead9);
const camera = new THREE.PerspectiveCamera(32, 1, 10, 20000);
camera.position.set(0, -200, 1100);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.12;
controls.minDistance = 120; controls.maxDistance = 6000;
controls.maxPolarAngle = Math.PI * 0.95; controls.minPolarAngle = Math.PI * 0.05;
controls.minAzimuthAngle = -Math.PI / 2.2; controls.maxAzimuthAngle = Math.PI / 2.2;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
scene.add(new THREE.HemisphereLight(0xfff6e6, 0xcbba98, 1.15));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-500, 700, 1400); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -1300, right: 1300, top: 1100, bottom: -1100, near: 100, far: 4000 });
sun.shadow.bias = -0.0005; scene.add(sun);

const G = {}; // 그룹
for (const k of ['board', 'panelEls', 'wires', 'boxes', 'conduits', 'fwires', 'devices', 'guides', 'motors', 'fx', 'handles']) { G[k] = new THREE.Group(); scene.add(G[k]); }
const woodA = MD.makeWoodTexture(512, 512, '#c9a678'), woodB = MD.makeWoodTexture(512, 512, '#e3c697');
let boardMesh, panelMesh;
const screwIndex = new Map(); // 나사 id → hit mesh
const hoverRing = new THREE.Mesh(new THREE.TorusGeometry(4.6, 1, 8, 24), new THREE.MeshBasicMaterial({ color: 0xffe14a, depthTest: false }));
hoverRing.renderOrder = 10; hoverRing.visible = false; scene.add(hoverRing);
const selRing = hoverRing.clone(); selRing.material = new THREE.MeshBasicMaterial({ color: 0x4aa3ff, depthTest: false }); scene.add(selRing);
const hintRings = [0, 1].map(() => { const r = hoverRing.clone(); r.material = new THREE.MeshBasicMaterial({ color: 0x3ecf73, depthTest: false }); r.scale.setScalar(1.5); scene.add(r); return r; });
const rubber = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffe14a, depthTest: false }));
rubber.visible = false; rubber.renderOrder = 9; scene.add(rubber);
let ghost = null;

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function setView(kind, instant) {
  const b = S.bounds;
  const fit = (w, h) => Math.max(h, w / camera.aspect) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  const to = kind === 'panel' ? { t: [0, 0, PZ], d: fit(470, 480) * 1.06, tilt: -0.2 } : kind === 'run' ? { t: [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0], d: fit(b.x1 - b.x0, b.y1 - b.y0) * 0.94, tilt: -0.3 } : { t: [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0], d: fit(b.x1 - b.x0, b.y1 - b.y0) * 1.04, tilt: -0.12 };
  const target = new THREE.Vector3(...to.t);
  const pos = new THREE.Vector3(to.t[0], to.t[1] + Math.sin(to.tilt) * to.d, Math.cos(to.tilt) * to.d);
  S.viewKind = kind;
  document.querySelectorAll('#camPills button').forEach((x) => x.classList.toggle('active', x.dataset.view === kind || (kind === 'board' && x.dataset.view === 'board2')));
  if (instant) { controls.target.copy(target); camera.position.copy(pos); return; }
  S.camAnim = { t0: performance.now(), p0: camera.position.clone(), p1: pos, q0: controls.target.clone(), q1: target };
}

// ───────────────────────── 문제 로드 ─────────────────────────
function prepareProblem(p) {
  const fam = familyOf(p);
  const boxes = {};
  for (const b of p.board.boxes) boxes[b.id] = b;
  // 단자대 방향: 접속되는 전선관/케이블의 끝 방향이 수평이면 세로 단자대
  for (const c of p.board.conduits) {
    for (const [id, a, q] of [[c.from, c.path[0], c.path[1]], [c.to, c.path[c.path.length - 1], c.path[c.path.length - 2]]]) {
      const b = boxes[id];
      if (b && b.kind === 'tb') b.vertical = Math.abs(a[1] - q[1]) < 1;
    }
  }
  for (const b of p.board.boxes) {
    if (b.kind === 'swbox') Object.assign(b, BOX_SIZE.swbox(b.items.length, b.orient));
    else if (b.kind === 'octbox') Object.assign(b, { w: 100, h: 100 });
    else if (b.kind === 'tb') Object.assign(b, BOX_SIZE.tb(4, b.vertical));
  }
  // 전선관 끝점을 기구 가장자리에 맞춤
  for (const c of p.board.conduits) {
    const clip = (id, i, j) => {
      const b = boxes[id]; if (!b) return;
      const e = c.path[i], q = c.path[j];
      const hw = b.w / 2, hh = b.h / 2;
      if (b.kind === 'tb') { // 단자대는 끝단에서 띄우지 않고 가장자리까지
        if (Math.abs(e[0] - q[0]) < 1) { e[0] = q[0] = b.x; e[1] = b.y + Math.sign(q[1] - b.y) * hh; } else { e[1] = q[1] = b.y; e[0] = b.x + Math.sign(q[0] - b.x) * hw; }
        return;
      }
      if (Math.abs(e[0] - q[0]) < 1) e[1] = b.y + Math.sign(q[1] - b.y) * hh; else e[0] = b.x + Math.sign(q[0] - b.x) * hw;
    };
    clip(c.from, 0, 1); clip(c.to, c.path.length - 1, c.path.length - 2);
  }
  return fam;
}

function loadProblem(id) {
  const p = JSON.parse(JSON.stringify(PROBLEMS.find((x) => x.id === id)));
  S.p = p; S.family = prepareProblem(p); S.ref = buildReference(p);
  const xs = [], ys = [];
  for (const b of p.board.boxes) { xs.push(b.x - b.w / 2, b.x + b.w / 2); ys.push(b.y - b.h / 2, b.y + b.h / 2); }
  for (const c of p.board.conduits) for (const q of c.path) { xs.push(q[0]); ys.push(q[1]); }
  S.bounds = { x0: Math.min(...xs) - 170, x1: Math.max(...xs) + 170, y0: Math.min(...ys) - 150, y1: Math.max(...ys) + 150 };
  Object.assign(S, { placed: {}, pwires: [], fwires: [], boxes: {}, conduits: [], inserted: {}, undo: [], sel: null, wireStart: null, carry: null, sim: null, hintWire: null, done: {} });
  try {
    const sv = JSON.parse(localStorage.getItem('sew-p' + id) || 'null');
    if (sv) for (const k of ['placed', 'pwires', 'fwires', 'boxes', 'conduits', 'inserted', 'done']) if (sv[k]) S[k] = sv[k];
  } catch (e) { /* ignore */ }
  S.seq = 1 + Math.max(0, ...S.pwires.concat(S.fwires, S.conduits).map((w) => w.id || 0));
  buildStatic(); rebuildAll();
  renderStages(); setStage(S.stage, true);
}
function save() {
  const { placed, pwires, fwires, boxes, conduits, inserted, done } = S;
  try { localStorage.setItem('sew-p' + S.p.id, JSON.stringify({ placed, pwires, fwires, boxes, conduits, inserted, done })); } catch (e) { /* ignore */ }
  updateCoach();
}
function pushUndo() {
  const { placed, pwires, fwires, boxes, conduits, inserted } = S;
  S.undo.push(JSON.stringify({ placed, pwires, fwires, boxes, conduits, inserted }));
  if (S.undo.length > 60) S.undo.shift();
}
function undo() {
  const u = S.undo.pop(); if (!u) return toast('되돌릴 작업이 없습니다');
  Object.assign(S, JSON.parse(u)); S.sel = null; S.wireStart = null;
  rebuildAll(); refreshUI(); save();
}

function pegboardTexture(w, h) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e8d9bd'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(146,110,64,.55)';
  for (let y = 16; y < 256; y += 32) for (let x = 16; x < 256; x += 32) { g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 512, h / 512);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function buildStatic() {
  G.board.clear();
  const b = S.bounds;
  const w = b.x1 - b.x0, h = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  boardMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 18), new THREE.MeshStandardMaterial({ map: pegboardTexture(w, h), roughness: 0.9 }));
  boardMesh.position.set(cx, cy, -9); boardMesh.receiveShadow = true;
  boardMesh.userData.type = 'board'; G.board.add(boardMesh);
  // 목재 프레임
  const frameMat = new THREE.MeshStandardMaterial({ map: woodA, roughness: 0.8 });
  const ft = 46;
  for (const [fw, fh, fx, fy] of [[w + ft * 2, ft, cx, b.y1 + ft / 2], [w + ft * 2, ft, cx, b.y0 - ft / 2], [ft, h, b.x0 - ft / 2, cy], [ft, h, b.x1 + ft / 2, cy]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 30), frameMat);
    f.position.set(fx, fy, -4); f.castShadow = true; f.receiveShadow = true; G.board.add(f);
  }
  // 작업대 선반
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(w + ft * 2, 34, 190), frameMat);
  shelf.position.set(cx, b.y0 - ft - 17, 78); shelf.castShadow = true; shelf.receiveShadow = true; G.board.add(shelf);
  // 크림 에나멜 제어판 + 코랄 트림
  panelMesh = new THREE.Mesh(new THREE.BoxGeometry(400, 420, PZ), new THREE.MeshStandardMaterial({ color: 0xfbf3df, roughness: 0.55 }));
  panelMesh.position.z = PZ / 2; panelMesh.receiveShadow = true; panelMesh.castShadow = true;
  panelMesh.userData.type = 'panel'; G.board.add(panelMesh);
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf0644a, roughness: 0.5 });
  const tt = 7;
  for (const [tw, th, tx, ty] of [[400 + tt * 2, tt, 0, 210 + tt / 2], [400 + tt * 2, tt, 0, -210 - tt / 2], [tt, 420, -200 - tt / 2, 0], [tt, 420, 200 + tt / 2, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(tw, th, PZ + 4), trimMat);
    m.position.set(tx, ty, PZ / 2); m.castShadow = true; G.board.add(m);
  }
  const lb = MD.labelPlane('제어함(제어판) 400×420', 150, 12, { bg: null, fg: '#8a6a3b' }); lb.position.set(0, -203, PZ + 0.3); G.board.add(lb);
}

// ───────────────────────── 제어판 재구성 ─────────────────────────
const router = new PanelRouter();
function refEl(id) { return S.p.panel.find((e) => e.id === id); }

function rebuildPanel() {
  G.panelEls.clear(); G.devices.clear();
  for (const [k] of screwIndex) if (isPanelScrew(k)) screwIndex.delete(k);
  const rects = [];
  for (const [id, pl] of Object.entries(S.placed)) {
    const e = refEl(id); if (!e) continue;
    const g = MD.buildPanelElement(e);
    g.position.set(pl.x, pl.y, PZ); g.rotation.z = pl.rot ? Math.PI : 0;
    G.panelEls.add(g);
    for (const [sid, m] of Object.entries(g.userData.screws)) { m.userData.el = id; screwIndex.set(sid, m); }
    rects.push({ x: pl.x, y: pl.y, w: g.userData.w, h: g.userData.h });
    const kind = S.inserted[id];
    if (kind) {
      const d = MD.buildDevice(kind, SOCKET_OF(id), g.userData.w, g.userData.h, id);
      d.position.copy(g.position); d.rotation.z = g.rotation.z; d.userData.socket = id;
      G.devices.add(d);
    }
  }
  // 기구와 기구 사이(같은 행)의 수직 배선 금지 — 사이 공간을 통행 불가로 처리
  const gaps = [];
  for (const a of rects) {
    let best = null;
    for (const b of rects) {
      if (b === a || b.x <= a.x) continue;
      const top = Math.min(a.y + a.h / 2, b.y + b.h / 2), bot = Math.max(a.y - a.h / 2, b.y - b.h / 2);
      if (top - bot < 10) continue;
      if (!best || b.x < best.b.x) best = { b, top, bot };
    }
    if (best) { const x0 = a.x + a.w / 2, x1 = best.b.x - best.b.w / 2; if (x1 > x0) gaps.push({ x: (x0 + x1) / 2, y: (best.top + best.bot) / 2, w: x1 - x0, h: best.top - best.bot - 3 }); }
  }
  S.rects = rects; S.gaps = gaps;
  router.setObstacles(rects.concat(gaps));
  scene.updateMatrixWorld(true);
}
const isPanelScrew = (sid) => { const d = devOf(sid); return d === 'F1' || d === 'F2' || S.p.panel.some((e) => e.id === d); };

function screwPos(sid) {
  const m = screwIndex.get(sid); if (!m) return null;
  const v = new THREE.Vector3(); m.getWorldPosition(v);
  let dir = m.userData.dir;
  if (m.userData.el && S.placed[m.userData.el]?.rot) dir = -dir;
  return { x: v.x, y: v.y, z: v.z, dir, el: m.userData.el };
}

const PANEL_BEND = 6; // 가장 안쪽 전선의 굽힘 반지름(mm)
const gyTex = (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 8; const g = c.getContext('2d');
  g.fillStyle = '#2f9e3a'; g.fillRect(0, 0, 64, 8); g.fillStyle = '#f2d21b'; g.fillRect(0, 0, 22, 8);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function wireMaterial(color, len) {
  const c = WIRE_COLORS[color];
  if (color === 'gy') { const t = gyTex.clone(); t.repeat.set(Math.max(1, len / 14), 1); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45 }); }
  return new THREE.MeshStandardMaterial({ color: c.hex, roughness: 0.45 });
}
function tubeFrom(pts3, color, radius, bend = 4, segLen = 3) {
  const path = new THREE.CurvePath();
  let cur = pts3[0].clone();
  for (let i = 1; i < pts3.length; i++) {
    if (i === pts3.length - 1) { if (cur.distanceTo(pts3[i]) > 0.01) path.add(new THREE.LineCurve3(cur, pts3[i])); break; }
    const a = pts3[i - 1], b = pts3[i], c = pts3[i + 1];
    const r = Math.min(Array.isArray(bend) ? bend[i] ?? 4 : bend, a.distanceTo(b) / 2, b.distanceTo(c) / 2);
    if (r < 0.05) continue;
    const p1 = b.clone().add(a.clone().sub(b).normalize().multiplyScalar(r));
    const p2 = b.clone().add(c.clone().sub(b).normalize().multiplyScalar(r));
    if (cur.distanceTo(p1) > 0.01) path.add(new THREE.LineCurve3(cur, p1));
    path.add(new THREE.QuadraticBezierCurve3(p1, b, p2)); cur = p2;
  }
  if (!path.curves.length) path.add(new THREE.LineCurve3(pts3[0], pts3[pts3.length - 1].clone().add(new THREE.Vector3(0.1, 0, 0))));
  const len = path.getLength();
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(4, Math.round(len / segLen)), radius, 7, false), wireMaterial(color, len));
  mesh.castShadow = true;
  return mesh;
}

const autoPath = new Map(); // 자동 정리된 전선의 2D 경로 (전선 id → 점열)
// ── 이미 그린 전선의 경로 수정 ──
function selWire() { return S.sel?.type === 'wire' && (S.stage === 'main' || S.stage === 'ctrl') ? S.pwires.find((w) => w.id === S.sel.id) : null; }
function wirePath(w) { return w.via ? manualPath2D(w) : autoPath.get(w.id); }
function remeshWire(w, dragging = false) {
  const old = G.wires.children.find((o) => o.userData.id === w.id);
  if (old) { G.wires.remove(old); old.geometry.dispose(); }
  addPanelWireMesh(w, dragging);
  G.wires.updateMatrixWorld(true);
}
const handleMat = new THREE.MeshBasicMaterial({ color: 0x4aa3ff, depthTest: false });
const midMat = new THREE.MeshBasicMaterial({ color: 0x3ecf73, depthTest: false });
function buildHandles() {
  G.handles.clear();
  const sc = selConduit();
  if (sc && sc._pts) { // 전선관: 구간 이동(파랑) · 꺾임 추가(초록)
    const pts = sc._pts;
    for (let k = 0; k + 1 < pts.length; k++) {
      const A = pts[k], B = pts[k + 1], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (len < 30) continue;
      const horiz = Math.abs(A[1] - B[1]) < 0.5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(horiz ? 30 : 14, horiz ? 14 : 30, 4), handleMat);
      m.position.set((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 34); m.renderOrder = 11;
      m.userData = { type: 'chandle', k, horiz };
      G.handles.add(m);
      if (len >= 140) for (const half of [0, 1]) {
        const t = half ? 0.75 : 0.25;
        const g = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 4, 16), midMat);
        g.rotation.x = Math.PI / 2; g.position.set(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, 34); g.renderOrder = 11;
        g.userData = { type: 'cmid', k, half, horiz };
        G.handles.add(g);
      }
    }
    G.handles.updateMatrixWorld(true);
    return;
  }
  const fw = selFWire();
  if (fw) { // 입선 전선: 경유점마다 손잡이
    const pts = fw.via || fieldAuto.get(fw.id) || [];
    const a = screwPos(fw.a), b = screwPos(fw.b);
    pts.forEach((q, i) => {
      const hs = Math.abs(q[0]) < 200 && Math.abs(q[1]) < 210 ? 7 : 13; // 제어판 안쪽은 작게
      const m = new THREE.Mesh(new THREE.BoxGeometry(hs, hs, 4), handleMat);
      m.position.set(q[0], q[1], fieldZ(q, i === 0 ? a : i === pts.length - 1 ? b : null) + 6); m.renderOrder = 11;
      m.userData = { type: 'fhandle', i };
      G.handles.add(m);
    });
    // 구간 가운데의 초록 손잡이: 끌면 그 자리에 꺾임(경유점)이 새로 생긴다
    if (a && b) {
      const full = [[a.x, a.y], ...pts, [b.x, b.y]];
      // 양 끝(단자 ↔ 첫/마지막 경유점)은 곡선이므로 손잡이를 곡선 위 가운데에 둔다
      const rr = pts.length ? fieldWirePoints(fw) : null;
      const curveMid = rr && rr.pts.length >= 24 + pts.length ? [rr.pts[6], rr.pts[rr.pts.length - 7]] : null;
      for (let k = 0; k + 1 < full.length; k++) {
        const A = full[k], B = full[k + 1];
        const endSeg = curveMid && (k === 0 || k === full.length - 2);
        if (Math.hypot(B[0] - A[0], B[1] - A[1]) < (endSeg ? 14 : 36)) continue;
        let mq = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], mz = fieldZ(mq, null) + 6;
        if (endSeg) { const cp = curveMid[k === 0 ? 0 : 1]; mq = [cp.x, cp.y]; mz = cp.z + 6; }
        const m = new THREE.Mesh(new THREE.CylinderGeometry(endSeg ? 3.6 : 5.5, endSeg ? 3.6 : 5.5, 4, 16), midMat);
        m.rotation.x = Math.PI / 2;
        m.position.set(mq[0], mq[1], mz); m.renderOrder = 11;
        m.userData = { type: 'fmid', k };
        G.handles.add(m);
      }
    }
    G.handles.updateMatrixWorld(true);
    return;
  }
  const w = selWire(); if (!w) return;
  const pts = wirePath(w); if (!pts) return;
  for (let k = 0; k + 1 < pts.length; k++) {
    const A = pts[k], B = pts[k + 1], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (len < 7) continue;
    const horiz = Math.abs(A[1] - B[1]) < 0.5;
    const m = new THREE.Mesh(new THREE.BoxGeometry(horiz ? 9 : 4.5, horiz ? 4.5 : 9, 2), handleMat);
    m.position.set((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, PZ + 7); m.renderOrder = 11;
    m.userData = { type: 'handle', k, horiz };
    G.handles.add(m);
    // 초록 손잡이(구간의 1/4, 3/4 지점): 끌면 구간이 가운데에서 꺾이며 그쪽 절반이 이동
    if (len >= 40) {
      for (const half of [0, 1]) {
        const t = half ? 0.75 : 0.25;
        const g = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 2, 14), midMat);
        g.rotation.x = Math.PI / 2;
        g.position.set(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, PZ + 7); g.renderOrder = 11;
        g.userData = { type: 'pmid', k, half, horiz };
        G.handles.add(g);
      }
    }
  }
  G.handles.updateMatrixWorld(true);
}
// 구간 끌기 시작: 자동 경로면 직접 경로로 바꾸고, 끝 구간이면 꺾임을 하나 추가
function startSegDrag(k, half) {
  const w = selWire(); const full = wirePath(w).map((q) => q.slice());
  if (half !== undefined) { // 구간을 가운데에서 둘로 나누고 한쪽 절반만 끈다 → 꺾임 추가
    const A = full[k], B = full[k + 1];
    const M = [snap((A[0] + B[0]) / 2, 2.5), snap((A[1] + B[1]) / 2, 2.5)];
    full.splice(k + 1, 0, M.slice(), M.slice());
    if (half === 1) k += 2;
  }
  const n = full.length;
  if (k + 1 === n - 1) full.splice(n - 1, 0, full[n - 1].slice());
  if (k === 0) { full.splice(1, 0, full[0].slice()); k = 1; }
  w.via = full.slice(1, -1);
  return { w, i: k - 1 }; // via 의 i, i+1 번째 점이 끌리는 구간
}
function moveSeg(d, pt) {
  const v = d.w.via, A = v[d.i], B = v[d.i + 1];
  if (d.horiz) { const y = clamp(snap(pt.y, 2.5), -206, 206); A[1] = y; B[1] = y; } else { const x = clamp(snap(pt.x, 2.5), -196, 196); A[0] = x; B[0] = x; }
  remeshWire(d.w, true);
}
function tidyVia(w) {
  const full = manualPath2D(w), out = [full[0]];
  for (let i = 1; i < full.length; i++) {
    const q = full[i], l = out[out.length - 1];
    if (Math.hypot(q[0] - l[0], q[1] - l[1]) < 0.5) continue; // 중복 점
    if (out.length >= 2) { const m = out[out.length - 2]; if ((Math.abs(m[0] - l[0]) < 0.5 && Math.abs(l[0] - q[0]) < 0.5) || (Math.abs(m[1] - l[1]) < 0.5 && Math.abs(l[1] - q[1]) < 0.5)) out.pop(); } // 일직선 위의 점
    out.push(q);
  }
  w.via = out.slice(1, -1);
}
function redrawSelected() {
  const w = selWire() || selFWire(); if (!w) return toast('먼저 전선을 클릭해 선택하세요');
  S.redraw = w.id; S.color = w.color; S.wireStart = w.a; S.via = []; S.sel = null; markSel();
  placeRing(selRing, w.a); placeRing(hintRings[1], w.b); hintRings[0].visible = false;
  renderTools();
  setHint(`경로 다시 그리기: 제어판을 클릭해 꺾이는 점을 차례로 지정하고, 끝 단자 <b>${w.b}</b> 를 클릭하세요 (Backspace 직전 점 취소 · Esc 취소)`);
}
function autoRouteSelected() {
  const w = selWire() || selFWire(); if (!w || !w.via) return;
  pushUndo(); delete w.via;
  if (S.stage === 'field') rebuildFieldWires(); else rebuildWires();
  markSel(); renderTools(); save();
}
function exitOf(s) {
  const pl = S.placed[s.el], e = refEl(s.el);
  const g = socketGeometry(SOCKET_OF(s.el), e.w, e.h);
  return { x: s.x, y: pl.y + s.dir * (g.h / 2 + 5) };
}
// 직접 그린 경로: 출구점 → 경유점들 → 출구점 (수평·수직 꺾임 보정)
function manualPath2D(w) {
  const a = screwPos(w.a), b = screwPos(w.b); if (!a || !b) return null;
  const ea = exitOf(a), eb = exitOf(b);
  const pts = [[ea.x, ea.y]];
  for (const q of w.via) {
    const l = pts[pts.length - 1];
    if (Math.abs(l[0] - q[0]) > 0.5 && Math.abs(l[1] - q[1]) > 0.5) pts.push([q[0], l[1]]);
    pts.push([q[0], q[1]]);
  }
  const l = pts[pts.length - 1];
  if (Math.abs(l[0] - eb.x) > 0.5 && Math.abs(l[1] - eb.y) > 0.5) pts.push([eb.x, l[1]]);
  pts.push([eb.x, eb.y]);
  return pts;
}
// 제어판 전선 굵기 (2.5㎟ / 1.5㎟) — 2.5mm 격자 위에서 나란한 전선이 서로 겹치지 않는 굵기
const PW_R = (color) => (WIRE_COLORS[color].size > 2 ? 1.25 : 1.05);
const FLAT_Z = PZ + 1.4;   // 판 위에 눕는 전선 중심 높이 (레벨 0)
const LAYER = 2.7;         // 교차하는 전선이 올라가는 높이 간격
// 단자 쪽 끝: 볼트 머리 아래(와셔 밑)에 물린 채로 소켓 가장자리까지 나와 판으로 내려간다
function screwLead(sc, rw) {
  const zu = sc.z - 1.8 - rw * 0.5; // 볼트 머리 아래면 - 전선 반지름 일부
  const ex = exitOf(sc);
  const edgeY = ex.y - sc.dir * 3.5;
  return [new THREE.Vector3(sc.x, sc.y, zu), new THREE.Vector3(sc.x, edgeY, zu)];
}
function panelWirePoints(w) {
  const a = screwPos(w.a), b = screwPos(w.b); if (!a || !b) return null;
  const ea = exitOf(a), eb = exitOf(b);
  const z = FLAT_Z;
  const rw = PW_R(w.color);
  const head = screwLead(a, rw), tail = screwLead(b, rw).reverse();
  let flat;
  if (w.via) flat = manualPath2D(w);
  else {
    const r = router.route(ea, eb);
    flat = [[ea.x, ea.y]];
    if (r) {
      router.markPath(r.cells);
      const mid = r.pts.slice(1, -1);
      if (mid.length) { mid[0] = Math.abs(mid[0][0] - r.pts[0][0]) < 0.01 ? [ea.x, mid[0][1]] : [mid[0][0], ea.y]; }
      if (mid.length) { const L = mid.length - 1, last = r.pts[r.pts.length - 1]; mid[L] = Math.abs(mid[L][0] - last[0]) < 0.01 ? [eb.x, mid[L][1]] : [mid[L][0], eb.y]; }
      for (const q of mid) flat.push([q[0], q[1]]);
      if (!mid.length && Math.abs(ea.x - eb.x) > 0.5 && Math.abs(ea.y - eb.y) > 0.5) flat.push([eb.x, ea.y]);
    } else flat.push([eb.x, ea.y]);
    flat.push([eb.x, eb.y]);
    autoPath.set(w.id, flat);
  }
  const pts = [...head];
  const f0 = pts.length;
  for (const q of flat) pts.push(new THREE.Vector3(q[0], q[1], z));
  const f1 = pts.length - 1;
  pts.push(...tail);
  pts.f0 = f0; pts.f1 = f1; pts.flat2d = flat;
  return pts;
}

function rebuildWires() {
  G.wires.clear(); router.clearUsed(); panelPts.clear();
  for (const w of S.pwires) addPanelWireMesh(w);
  refreshBends();
}
// ── 제어판 배선의 굽힘: 나란히 꺾이는 전선은 같은 중심의 동심원으로 (간격 유지) ──
const panelPts = new Map(); // 전선 id → 3D 점열 (경로 재계산 없이 다시 그리기 위한 보관)
// 모든 전선의 직각 꺾임 목록. u = 꺾임 안쪽(원호 중심 쪽)을 가리키는 대각 방향 (성분 ±1)
function panelCorners() {
  const out = [];
  for (const [id, pts] of panelPts) {
    for (let i = 1; i + 1 < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      if (i <= pts.f0 || i >= pts.f1) continue; // 단자로 오르내리는 구간 제외
      if (Math.abs(a.z - b.z) > 0.3 || Math.abs(b.z - c.z) > 0.3) continue; // 교차 고개 구간 제외
      const d1 = [Math.sign(Math.round((b.x - a.x) * 2)), Math.sign(Math.round((b.y - a.y) * 2))];
      const d2 = [Math.sign(Math.round((c.x - b.x) * 2)), Math.sign(Math.round((c.y - b.y) * 2))];
      if (Math.abs(d1[0]) + Math.abs(d1[1]) !== 1 || Math.abs(d2[0]) + Math.abs(d2[1]) !== 1 || d1[0] * d2[0] + d1[1] * d2[1] !== 0) continue;
      out.push({ id, i, x: b.x, y: b.y, ux: d2[0] - d1[0], uy: d2[1] - d1[1] });
    }
  }
  return out;
}
// 두 전선의 판 위 경로가 교차하거나 같은 선 위에서 겹치면 충돌
function flatConflict(P, Q, withCross = true) {
  for (let i = 1; i < P.length; i++) for (let j = 1; j < Q.length; j++) {
    const a = P[i - 1], b = P[i], c = Q[j - 1], d = Q[j];
    const hA = Math.abs(a[1] - b[1]) < 0.3, hB = Math.abs(c[1] - d[1]) < 0.3;
    const vA = Math.abs(a[0] - b[0]) < 0.3, vB = Math.abs(c[0] - d[0]) < 0.3;
    if (hA && hB && !vA && !vB) { // 둘 다 수평: 같은 높이에서 구간이 겹침
      if (Math.abs(a[1] - c[1]) < 2.0 && Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) - Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])) > 1.2) return true;
    } else if (vA && vB && !hA && !hB) { // 둘 다 수직
      if (Math.abs(a[0] - c[0]) < 2.0 && Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])) - Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])) > 1.2) return true;
    } else if (withCross && ((hA && vB) || (vA && hB))) { // 수평 × 수직 교차
      const [H, V] = hA ? [[a, b], [c, d]] : [[c, d], [a, b]];
      const x = V[0][0], y = H[0][1], e = 0.6;
      if (x > Math.min(H[0][0], H[1][0]) - e && x < Math.max(H[0][0], H[1][0]) + e && y > Math.min(V[0][1], V[1][1]) - e && y < Math.max(V[0][1], V[1][1]) + e) return true;
    }
  }
  return false;
}
const wireLevel = new Map(); // 전선 id → 바닥 층(0 = 판 바로 위). 같은 선 위에서 겹치는 전선만 층을 나눈다
// 교차점에서 위로 넘어가는 전선의 높이를 기록 (전선 id → [{x, y, h, horiz}])
const wireHops = new Map();
function assignLevels() {
  const ids = [...panelPts.keys()].sort((p, q) => p - q);
  const flat = new Map(ids.map((id) => [id, panelPts.get(id).flat2d || []]));
  // 1) 겹침(같은 선 위) 그래프 → 층 배정 (DSATUR)
  const nb = new Map(ids.map((id) => [id, []]));
  for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) {
    if (flatConflict(flat.get(ids[x]), flat.get(ids[y]), false)) { nb.get(ids[x]).push(ids[y]); nb.get(ids[y]).push(ids[x]); }
  }
  wireLevel.clear();
  const left = new Set(ids);
  while (left.size) {
    let best = null, bs = -1, bd = -1;
    for (const id of left) {
      const sat = new Set(nb.get(id).filter((o) => wireLevel.has(o)).map((o) => wireLevel.get(o))).size, deg = nb.get(id).length;
      if (sat > bs || (sat === bs && deg > bd)) { best = id; bs = sat; bd = deg; }
    }
    const used = new Set(nb.get(best).filter((o) => wireLevel.has(o)).map((o) => wireLevel.get(o)));
    let lv = 0; while (used.has(lv)) lv++;
    wireLevel.set(best, lv); left.delete(best);
  }
  // 2) 교차점: 나중에 깐 전선(id 가 큰 쪽)이 먼저 깐 전선 위로 넘어간다
  wireHops.clear();
  const segs = (P) => { const o = []; for (let i = 1; i < P.length; i++) o.push([P[i - 1], P[i]]); return o; };
  const atPoint = new Map(); // "x,y" → 그 점을 이미 지나는 최고 높이
  for (const id of ids) {
    const hops = [];
    for (const [a, b] of segs(flat.get(id))) {
      const hA = Math.abs(a[1] - b[1]) < 0.3, vA = Math.abs(a[0] - b[0]) < 0.3;
      if (hA === vA) continue;
      for (const o of ids) {
        if (o >= id) break;
        for (const [c, d] of segs(flat.get(o))) {
          const hB = Math.abs(c[1] - d[1]) < 0.3, vB = Math.abs(c[0] - d[0]) < 0.3;
          if (hB === vB || hA === hB) continue;
          const [H, V] = hA ? [[a, b], [c, d]] : [[c, d], [a, b]];
          const x = V[0][0], y = H[0][1], e = 2.6; // 끝점 근처(단자 출구·꺾임)는 제외
          if (x > Math.min(H[0][0], H[1][0]) + e && x < Math.max(H[0][0], H[1][0]) - e && y > Math.min(V[0][1], V[1][1]) + e && y < Math.max(V[0][1], V[1][1]) - e) {
            const key = x.toFixed(1) + ',' + y.toFixed(1);
            const under = Math.max(atPoint.get(key) ?? (wireLevel.get(o) || 0), wireLevel.get(o) || 0);
            const h = Math.max(wireLevel.get(id) || 0, under + 1);
            if (h > (wireLevel.get(id) || 0)) hops.push({ x, y, h, horiz: hA });
            atPoint.set(key, Math.max(atPoint.get(key) ?? 0, h));
          }
        }
      }
    }
    wireHops.set(id, hops);
  }
  // 3) 판 위 구간을 다시 만든다 (교차점마다 작은 고개)
  for (const id of ids) {
    const pts = panelPts.get(id), base = FLAT_Z + (wireLevel.get(id) || 0) * LAYER;
    const P = flat.get(id), hops = wireHops.get(id) || [];
    const mid = [];
    for (let i = 0; i < P.length; i++) {
      mid.push(new THREE.Vector3(P[i][0], P[i][1], base));
      if (i + 1 >= P.length) break;
      const a = P[i], b = P[i + 1], horiz = Math.abs(a[1] - b[1]) < 0.3;
      const sgn = horiz ? Math.sign(b[0] - a[0]) : Math.sign(b[1] - a[1]);
      const on = hops.filter((hp) => hp.horiz === horiz && (horiz ? Math.abs(hp.y - a[1]) < 0.3 && (hp.x - a[0]) * sgn > 0 && (b[0] - hp.x) * sgn > 0 : Math.abs(hp.x - a[0]) < 0.3 && (hp.y - a[1]) * sgn > 0 && (b[1] - hp.y) * sgn > 0));
      on.sort((p, q) => (horiz ? (p.x - q.x) * sgn : (p.y - q.y) * sgn));
      for (const hp of on) {
        const z = FLAT_Z + hp.h * LAYER;
        for (const [off, zz] of [[-6, base], [-2.2, z], [2.2, z], [6, base]]) {
          mid.push(new THREE.Vector3(horiz ? hp.x + off * sgn : a[0], horiz ? a[1] : hp.y + off * sgn, zz));
        }
      }
    }
    const head = pts.slice(0, pts.f0), tail = pts.slice(pts.f1 + 1);
    const np = [...head, ...mid, ...tail];
    np.f0 = head.length; np.f1 = head.length + mid.length - 1; np.flat2d = P;
    panelPts.set(id, np);
  }
}
function bendsFor(id, corners) {
  const pts = panelPts.get(id); if (!pts) return PANEL_BEND;
  const bend = pts.map(() => 5);
  for (const c of corners) {
    if (c.id !== id) continue;
    // 같은 방향으로 꺾이면서 안쪽 대각선 위에 촘촘히(레인 간격) 이어진 다른 전선들의 꺾임을 센다
    const ts = [];
    for (const k of corners) {
      if (k.id === id || k.ux !== c.ux || k.uy !== c.uy || (wireLevel.get(k.id) || 0) !== (wireLevel.get(id) || 0)) continue;
      const tx = (k.x - c.x) * c.ux, ty = (k.y - c.y) * c.uy;
      if (tx > 0.3 && Math.abs(tx - ty) < 0.8) ts.push(tx);
    }
    ts.sort((p, q) => p - q);
    let inner = 0;
    for (const t of ts) { if (t - inner > 4.6) break; inner = t; }
    bend[c.i] = Math.min(PANEL_BEND + inner, 45); // 가장 안쪽 전선이 기본 반지름, 바깥쪽은 간격만큼 더 크게
  }
  return bend;
}
function panelMesh3D(w, pts, bend) {
  const m = tubeFrom(pts, w.color, PW_R(w.color), bend, 1.4);
  m.userData = { type: 'wire', id: w.id, panel: true, bendKey: (Array.isArray(bend) ? bend.join() : String(bend)) + '|' + (wireLevel.get(w.id) || 0) + '|' + (wireHops.get(w.id) || []).map((h) => h.x + ',' + h.y + ',' + h.h).join(';') };
  return m;
}
// 굽힘 반지름이 달라진 전선만 다시 그린다 (경로는 그대로)
function refreshBends() {
  clearTimeout(bendTimer); bendTimer = 0; bendQueued = false;
  assignLevels();
  const corners = panelCorners();
  for (const w of S.pwires) {
    const pts = panelPts.get(w.id); if (!pts) continue;
    const bend = bendsFor(w.id, corners), key = bend.join() + '|' + (wireLevel.get(w.id) || 0) + '|' + (wireHops.get(w.id) || []).map((h) => h.x + ',' + h.y + ',' + h.h).join(';');
    const old = G.wires.children.find((o) => o.userData.id === w.id);
    if (old && old.userData.bendKey === key) continue;
    if (old) { G.wires.remove(old); old.geometry.dispose(); }
    G.wires.add(panelMesh3D(w, pts, bend));
  }
  G.wires.updateMatrixWorld(true);
  if (selBox) markSel();
}
let bendTimer = 0, bendQueued = false;
function addPanelWireMesh(w, dragging = false) {
  const pts = panelWirePoints(w); if (!pts) { panelPts.delete(w.id); return; }
  panelPts.set(w.id, pts);
  { const zf = FLAT_Z + (wireLevel.get(w.id) || 0) * LAYER; for (let k = pts.f0; k <= pts.f1; k++) pts[k].z = zf; }
  G.wires.add(panelMesh3D(w, pts, bendsFor(w.id, panelCorners())));
  // 이웃 전선의 층·고개·반지름도 맞춘다. 같은 작업에서 여러 가닥을 깔면 끝난 직후(화면 그리기 전) 한 번에 갱신
  // 손잡이로 끄는 중에는 매 움직임마다 계산하지 않고 잠깐 멈췄을 때 갱신 (손을 떼면 즉시 갱신)
  if (dragging) { if (!bendTimer) bendTimer = setTimeout(refreshBends, 120); return; }
  if (!bendQueued) { bendQueued = true; queueMicrotask(() => { if (bendQueued) refreshBends(); }); }
}

// ───────────────────────── 작업판(배관) 재구성 ─────────────────────────
function refBox(id) { return S.p.board.boxes.find((b) => b.id === id); }
function boxAt(id) {
  if (id === 'CB') return { x: 0, y: 0, w: 400, h: 420, kind: 'controlbox', id };
  const u = S.boxes[id]; if (!u) return null;
  return { ...refBox(id), x: u.x, y: u.y };
}
function conduitPath(c) {
  if (c.path && boxAt(c.from) && boxAt(c.to)) return c.path.map((q) => q.slice());
  return conduitAuto(c);
}
function conduitAuto(c) {
  const A = boxAt(c.from), B = boxAt(c.to); if (!A || !B) return null;
  const refs = S.p.board.conduits;
  let rc = refs.find((r) => r.from === c.from && r.to === c.to), rev = false;
  if (!rc) { rc = refs.find((r) => r.from === c.to && r.to === c.from); rev = !!rc; }
  if (rc) {
    const rp = rev ? rc.path.slice().reverse() : rc.path;
    const rA = c.from === 'CB' ? { x: 0, y: 0 } : refBox(c.from), rB = c.to === 'CB' ? { x: 0, y: 0 } : refBox(c.to);
    const dF = [A.x - rA.x, A.y - rA.y], dT = [B.x - rB.x, B.y - rB.y];
    const s = rp[0], e = rp[rp.length - 1];
    return rp.map((q, i) => {
      if (i === 0) return [q[0] + dF[0], q[1] + dF[1]];
      if (i === rp.length - 1) return [q[0] + dT[0], q[1] + dT[1]];
      const x = Math.abs(q[0] - s[0]) < 1 ? q[0] + dF[0] : Math.abs(q[0] - e[0]) < 1 ? q[0] + dT[0] : q[0] + dF[0];
      const y = Math.abs(q[1] - s[1]) < 1 ? q[1] + dF[1] : Math.abs(q[1] - e[1]) < 1 ? q[1] + dT[1] : q[1] + dF[1];
      return [x, y];
    });
  }
  // 도면에 없는 구간: ㄱ자 경로
  const sy = Math.sign(B.y - A.y) || 1, sx = Math.sign(A.x - B.x) || 1;
  if (Math.abs(A.x - B.x) < 20) return [[A.x, A.y + sy * A.h / 2], [A.x, B.y - sy * B.h / 2]];
  if (Math.abs(A.y - B.y) < 20) return [[A.x - sx * A.w / 2, A.y], [B.x + sx * B.w / 2, A.y]];
  return [[A.x, A.y + sy * A.h / 2], [A.x, B.y], [B.x + sx * B.w / 2, B.y]];
}
const polyLen = (pts) => pts.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0);
function pointAt(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= L || i === pts.length - 1) { const t = L ? Math.min(1, d / L) : 0; return { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, ang: Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) }; }
    d -= L;
  }
  return { x: pts[0][0], y: pts[0][1], ang: 0 };
}
function nearestOnPoly(pts, x, y) {
  let best = { d: Infinity, s: 0 }, acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0], by = pts[i][1];
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2, L = Math.sqrt(L2);
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)) : 0;
    const d = Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t));
    if (d < best.d) best = { d, s: acc + L * t };
    acc += L;
  }
  return best;
}

function rebuildBoard() {
  G.boxes.clear(); G.conduits.clear(); G.motors.clear();
  for (const [k] of screwIndex) if (!isPanelScrew(k)) screwIndex.delete(k);
  S.boxObj = {};
  for (const id of Object.keys(S.boxes)) {
    const b = boxAt(id); if (!b) continue;
    const g = MD.buildBox(b, S.family);
    g.position.set(b.x, b.y, 0); G.boxes.add(g); S.boxObj[id] = g;
    for (const [sid, m] of Object.entries(g.userData.screws)) { m.userData.box = id; screwIndex.set(sid, m); }
    if (id === 'TB2' || id === 'TB3') {
      const m = MD.buildMotor(id === 'TB2' ? 'M1' : 'M2');
      placeMotor(m, b);
      m.scale.setScalar(0.8); m.userData.tb = id; G.motors.add(m);
    }
  }
  const translucent = S.stage === 'field';
  for (const c of S.conduits) addConduitMeshes(c, translucent);
  scene.updateMatrixWorld(true);
}
function addConduitMeshes(c, translucent = S.stage === 'field') {
  {
    const pts = conduitPath(c); if (!pts) return;
    c._pts = pts; c._len = polyLen(pts);
    const g = MD.buildConduit(c.type, pts, { opacity: translucent ? 0.38 : 1 });
    g.userData.type = 'conduit'; g.userData.id = c.id;
    g.traverse((o) => { o.userData.type = 'conduit'; o.userData.id = c.id; });
    G.conduits.add(g);
    for (const d of c.saddles || []) {
      const q = pointAt(pts, d);
      const sd = MD.buildSaddle(c.type); sd.position.set(q.x, q.y, 0); sd.rotation.z = q.ang + Math.PI / 2;
      sd.traverse((o) => { o.userData = { type: 'saddle', id: c.id, d }; }); G.conduits.add(sd);
    }
    for (const [end, on] of Object.entries(c.conn || {})) {
      if (!on) continue;
      const q = end === 'from' ? pointAt(pts, 8) : pointAt(pts, c._len - 8);
      const cn = MD.buildConnector(c.type); cn.position.set(q.x, q.y, MD.CONDUIT[c.type].r + 1); cn.rotation.z = q.ang - Math.PI / 2;
      cn.traverse((o) => { o.userData = { type: 'connector', id: c.id, end }; }); G.conduits.add(cn);
    }
  }
}
// ── 배관 경로 수정 ──
function selConduit() { return S.sel?.type === 'conduit' && S.stage === 'pipe' && !S.tool ? S.conduits.find((c) => c.id === S.sel.id) : null; }
function remeshConduit(c) {
  for (const o of G.conduits.children.filter((o) => o.userData.id === c.id)) G.conduits.remove(o);
  addConduitMeshes(c, false); G.conduits.updateMatrixWorld(true);
}
// 수평·수직이 아닌 연결에 꺾임을 넣고, 중복 점·일직선 위의 점을 정리
function orthoTidy(list) {
  const o = [list[0].slice()];
  for (const q of list.slice(1)) { const l = o[o.length - 1]; if (Math.abs(l[0] - q[0]) > 0.5 && Math.abs(l[1] - q[1]) > 0.5) o.push([q[0], l[1]]); o.push(q.slice()); }
  const out = [o[0]];
  for (let i = 1; i < o.length; i++) {
    const q = o[i], l = out[out.length - 1];
    if (Math.hypot(q[0] - l[0], q[1] - l[1]) < 0.5 && i < o.length - 1) continue;
    if (out.length >= 2) { const m = out[out.length - 2]; if ((Math.abs(m[0] - l[0]) < 0.5 && Math.abs(l[0] - q[0]) < 0.5) || (Math.abs(m[1] - l[1]) < 0.5 && Math.abs(l[1] - q[1]) < 0.5)) out.pop(); }
    out.push(q);
  }
  return out.length >= 2 ? out : [o[0], o[o.length - 1]];
}
// 끝 구간을 옮길 때 끝점이 기구(박스) 가장자리 안에서만 미끄러지도록 하는 범위
function endRange(boxId, horiz) {
  const b = boxAt(boxId); if (!b) return [-1e9, 1e9];
  const half = (horiz ? b.h : b.w) / 2, m = Math.min(12, half - 3), c0 = horiz ? b.y : b.x;
  return [c0 - half + m, c0 + half - m];
}
function startConduitDrag(c, k, half) {
  const full = conduitPath(c);
  if (half !== undefined) {
    const A = full[k], B = full[k + 1];
    const M = [snap((A[0] + B[0]) / 2, 5), snap((A[1] + B[1]) / 2, 5)];
    full.splice(k + 1, 0, M.slice(), M.slice());
    if (half === 1) k += 2;
  }
  c.path = full;
  return { c, k };
}
function moveConduitSeg(d, pt) {
  const P = d.c.path, A = P[d.k], B = P[d.k + 1], ax = d.horiz ? 1 : 0;
  let v = snap(d.horiz ? pt.y : pt.x, 5);
  if (d.k === 0) { const r = endRange(d.c.from, d.horiz); v = clamp(v, r[0], r[1]); }
  if (d.k + 1 === P.length - 1) { const r = endRange(d.c.to, d.horiz); v = clamp(v, r[0], r[1]); }
  A[ax] = v; B[ax] = v;
  remeshConduit(d.c);
}
function finishConduitEdit(c) {
  c.path = orthoTidy(c.path);
  const len = polyLen(c.path);
  c.saddles = (c.saddles || []).map((x) => Math.min(x, Math.round(len)));
  rebuildBoard(); rebuildFieldWires(); markSel(); refreshUI(); save();
}
// 기구를 끌 때 연결된 전선관이 따라오게 한다 (직접 수정한 경로는 끝부분만 함께 이동)
function followConduits(boxId, dx, dy) {
  if (!dx && !dy) return;
  for (const c of S.conduits) {
    if (c.from !== boxId && c.to !== boxId) continue;
    if (c.path) {
      const P = c.path;
      for (const [isEnd, e, nb] of [[c.from === boxId, 0, 1], [c.to === boxId, P.length - 1, P.length - 2]]) {
        if (!isEnd) continue;
        if (P.length >= 3) { // 끝 구간의 방향을 유지하도록 이웃 꺾임도 같이 이동
          if (Math.abs(P[e][0] - P[nb][0]) < 0.5) P[nb][0] += dx; else P[nb][1] += dy;
        }
        P[e][0] += dx; P[e][1] += dy;
      }
      c.path = orthoTidy(P);
    }
    remeshConduit(c);
  }
}
function placeMotor(m, b) {
  const side = b.x < 0 ? -1 : 1;
  if (b.vertical) m.position.set(b.x + side * 95, b.y, 0); else m.position.set(b.x + 95, b.y - 10, 0);
  if (m.position.x + 60 > S.bounds.x1 || m.position.x - 60 < S.bounds.x0) m.position.set(b.x, b.y - 80, 0);
}
// 기구를 끌 때 입선 전선도 따라오게 한다
let fwLast = 0;
function followFieldWires(boxId, prev, dx, dy) {
  if (!S.fwires.length || (!dx && !dy)) return;
  S.boxObj[boxId].updateMatrixWorld(true); // 단자(나사) 위치 갱신
  // 직접 수정한 전선: 옮기기 전 기구 영역 안에 있던 경유점만 기구와 함께 이동
  const rb = refBox(boxId);
  for (const w of S.fwires) {
    if (!w.via) continue;
    for (const q of w.via) if (Math.abs(q[0] - prev.x) <= rb.w / 2 + 15 && Math.abs(q[1] - prev.y) <= rb.h / 2 + 15) { q[0] += dx; q[1] += dy; }
  }
  // 전선 수가 많으므로 다시 그리기는 짧은 간격으로 제한 (놓을 때 한 번 더 그림)
  const now = performance.now();
  if (now - fwLast < 40) return;
  fwLast = now; rebuildFieldWires();
}
function resetConduitPaths(boxId) {
  let n = 0;
  for (const c of S.conduits) if (c.path && (c.from === boxId || c.to === boxId)) { delete c.path; n++; }
  if (n) toast(`기구를 옮겨 연결된 전선관 ${n}개의 수정 경로를 자동 경로로 되돌렸습니다`);
}
function pathDeviation(a, b) {
  const one = (p, q) => { let mx = 0; for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), n = Math.max(1, Math.ceil(L / 10)); for (let k = 0; k <= n; k++) mx = Math.max(mx, nearestOnPoly(q, p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * k) / n, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * k) / n).d); } return mx; };
  return Math.max(one(a, b), one(b, a));
}

// 박스 → 제어함까지의 배관 경로(점열)
// 전선관 굴곡 반지름 (models.js 의 buildConduit 과 동일)
const BEND_R = (type) => (type === 'CABLE' ? 40 : 100);
function routeToCB(boxId) {
  const prev = new Map([[boxId, null]]); const q = [boxId];
  while (q.length) {
    const b = q.shift();
    if (b === 'CB') break;
    for (const c of S.conduits) {
      if (!c._pts) continue;
      const o = c.from === b ? c.to : c.to === b ? c.from : null;
      if (!o || prev.has(o)) continue;
      prev.set(o, { c, from: b }); q.push(o);
    }
  }
  if (!prev.has('CB')) return null;
  const segs = []; let cur = 'CB';
  while (prev.get(cur)) { const { c, from } = prev.get(cur); const sg = c.to === cur ? c._pts.slice().reverse() : c._pts.slice(); sg.bendR = BEND_R(c.type); segs.push(sg); cur = from; }
  return segs; // CB → box 순서의 경로들
}
// 단자(나사)에서 경로의 첫 점 Q 까지를 부드러운 곡선(3차 베지어)으로 잇는다.
// t = Q 에서 경로가 진행하는 방향(단위 벡터). 반환: 나사 → Q 직전까지의 점열
function leadCurve(sc, panel, Q, t) {
  // 볼트 머리 아래에 물린 끝 → 머리 밖으로 수평으로 나온 뒤 곡선
  const zu = sc.z - 1.8 - 0.9;
  const hx = panel ? 0 : Q.x - sc.x, hy = panel ? sc.dir : Q.y - sc.y, hl = Math.hypot(hx, hy) || 1;
  const p00 = new THREE.Vector3(sc.x, sc.y, zu);
  const p0 = new THREE.Vector3(sc.x + (hx / hl) * 5, sc.y + (hy / hl) * 5, zu);
  const L = clamp(p0.distanceTo(Q) * 0.42, 6, 48);
  const p1 = panel ? new THREE.Vector3(sc.x, sc.y + sc.dir * L, PZ + 4) : new THREE.Vector3(p0.x + (hx / hl) * 4, p0.y + (hy / hl) * 4, zu + Math.min(L, 22));
  const p2 = Q.clone().sub(t.clone().multiplyScalar(L));
  const c = new THREE.CubicBezierCurve3(p0, p1, p2, Q);
  const n = 12, out = [p00];
  for (let k = 0; k < n; k++) out.push(c.getPoint(k / n));
  return out;
}
// 같은 박스 안 점퍼: 양 끝을 볼트 머리 아래로
function underHead(sc, toward) {
  const zu = sc.z - 1.8 - 0.9, hx = toward.x - sc.x, hy = toward.y - sc.y, hl = Math.hypot(hx, hy) || 1;
  return [new THREE.Vector3(sc.x, sc.y, zu), new THREE.Vector3(sc.x + (hx / hl) * 5, sc.y + (hy / hl) * 5, zu)];
}
function fieldWirePoints(w) {
  const a = screwPos(w.a), b = screwPos(w.b); if (!a || !b) return null;
  const pa = isPanelScrew(w.a), pb = isPanelScrew(w.b);
  const h = ((w.id * 37) % 9) - 4;
  const v = (s, dz = 0.8) => new THREE.Vector3(s.x, s.y, s.z + dz);
  // core = 전선관(또는 직접 지정한 경유점)을 지나는 구간. 양 끝은 단자까지 곡선으로 연결
  let core, rad, ok = true;
  if (w.via) { // 직접 수정한 경로
    core = []; rad = [];
    w.via.forEach((q, i) => {
      core.push(new THREE.Vector3(q[0], q[1], fieldZ(q, i === 0 ? a : i === w.via.length - 1 ? b : null)));
      // 전선관의 꺾임 위에 놓인 경유점은 전선관과 같은 반지름으로 굽힌다
      let r = Math.abs(q[0]) < 200 && Math.abs(q[1]) < 210 ? 14 : 6; // 제어판 안쪽 경유점은 더 완만하게
      for (const c of S.conduits) { if (!c._pts) continue; for (let k = 1; k + 1 < c._pts.length; k++) if (Math.hypot(c._pts[k][0] - q[0], c._pts[k][1] - q[1]) <= 7) r = BEND_R(c.type); }
      rad.push(r);
    });
  } else if (pa === pb) { // 같은 영역(점퍼): 단자 위로 살짝 솟는 호
    const lift = Math.min(22, 8 + Math.hypot(a.x - b.x, a.y - b.y) * 0.35);
    const ha = underHead(a, b), hb = underHead(b, a);
    const c = new THREE.CubicBezierCurve3(ha[1], new THREE.Vector3(ha[1].x + (6 + h) * 0.5, ha[1].y, a.z + lift), new THREE.Vector3(hb[1].x + (6 + h) * 0.5, hb[1].y, b.z + lift), hb[1]);
    fieldAuto.set(w.id, []);
    return { pts: [ha[0], ...c.getPoints(14), hb[0]], ok: true, rad: 3 };
  } else {
    const fid = pa ? w.b : w.a;
    const segs = routeToCB(screwIndex.get(fid).userData.box);
    if (!segs) { fieldAuto.set(w.id, []); const P = pa ? a : b, F = pa ? b : a; return { pts: [v(a), new THREE.Vector3((P.x + F.x) / 2, (P.y + F.y) / 2, 120), v(b)], ok: false, rad: 4 }; }
    core = []; rad = [];
    for (const sg of segs) sg.forEach((q, k) => { core.push(new THREE.Vector3(q[0] + h * 0.6, q[1] + h * 0.6, 11)); rad.push(k > 0 && k < sg.length - 1 ? sg.bendR : 4); });
    if (!pa) { core.reverse(); rad.reverse(); } // 항상 w.a → w.b 순서
    fieldAuto.set(w.id, core.map((q) => [Math.round(q.x * 2) / 2, Math.round(q.y * 2) / 2]));
  }
  if (!core.length) { // 경유점 없이 단자끼리 직접
    const c = new THREE.CubicBezierCurve3(v(a), pa ? new THREE.Vector3(a.x, a.y + a.dir * 20, PZ + 4) : new THREE.Vector3(a.x, a.y, a.z + 20), pb ? new THREE.Vector3(b.x, b.y + b.dir * 20, PZ + 4) : new THREE.Vector3(b.x, b.y, b.z + 20), v(b));
    return { pts: c.getPoints(16), ok, rad: 3 };
  }
  const n = core.length;
  const dirOf = (from, to, fallback) => { const d = to.clone().sub(from); return d.lengthSq() > 0.01 ? d.normalize() : fallback; };
  const t0 = dirOf(core[0], n > 1 ? core[1] : v(b), new THREE.Vector3(0, 1, 0));
  const t1 = dirOf(core[n - 1], n > 1 ? core[n - 2] : v(a), new THREE.Vector3(0, -1, 0));
  const head = leadCurve(a, pa, core[0], t0), tail = leadCurve(b, pb, core[n - 1], t1).reverse();
  const pts = [...head, ...core, ...tail];
  const rr = [...head.map(() => 2), ...rad, ...tail.map(() => 2)];
  return { pts, ok, rad: rr };
}
const fieldAuto = new Map(); // 입선 전선의 자동 경로 (전선 id → 경유점)
// 경유점 높이: 제어판 위는 판 높이, 박스 위(단자 근처)는 박스 높이, 그 외는 전선관 높이
function fieldZ(q, near) {
  if (near && Math.hypot(q[0] - near.x, q[1] - near.y) < 45 && near.z > 30) return near.z + 8;
  for (const [id, u] of Object.entries(S.boxes)) { const b = refBox(id); if (b && b.kind === 'swbox' && Math.abs(q[0] - u.x) < b.w / 2 && Math.abs(q[1] - u.y) < b.h / 2) return 56; }
  return Math.abs(q[0]) < 200 && Math.abs(q[1]) < 210 ? PZ + 3 : 11;
}
function selFWire() { return S.sel?.type === 'wire' && S.stage === 'field' ? S.fwires.find((w) => w.id === S.sel.id) : null; }
function remeshFWire(w) {
  const old = G.fwires.children.find((o) => o.userData.id === w.id);
  if (old) { G.fwires.remove(old); old.geometry.dispose(); }
  const r = fieldWirePoints(w); if (!r) return;
  const m = tubeFrom(r.pts, w.color, WIRE_COLORS[w.color].size > 2 ? 2.2 : 1.8, r.rad);
  m.userData = { type: 'wire', id: w.id, panel: false };
  G.fwires.add(m); G.fwires.updateMatrixWorld(true);
}
// 직접 수정한 입선 전선이 전선관·박스·제어판 밖으로 노출되는지 검사
function fieldRouteIssues() {
  const out = [];
  const inRect = (x, y, cx, cy, w, h, pad) => Math.abs(x - cx) <= w / 2 + pad && Math.abs(y - cy) <= h / 2 + pad;
  for (const w of S.fwires) {
    if (!w.via) continue;
    const a = screwPos(w.a), b = screwPos(w.b); if (!a || !b) continue;
    const pts = [[a.x, a.y], ...w.via, [b.x, b.y]];
    let bad = false;
    for (let i = 1; i < pts.length && !bad; i++) {
      const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]), n = Math.max(1, Math.ceil(L / 10));
      for (let k = 0; k <= n && !bad; k++) {
        const x = pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / n, y = pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / n;
        if (inRect(x, y, 0, 0, 400, 420, 6)) continue;
        if (Object.entries(S.boxes).some(([id, u]) => { const rb = refBox(id); return rb && inRect(x, y, u.x, u.y, rb.w, rb.h, 12); })) continue;
        if (S.conduits.some((c) => c._pts && nearestOnPoly(c._pts, x, y).d <= 16)) continue;
        bad = true;
      }
    }
    if (bad) out.push({ sev: 'fail', msg: `전선이 전선관 밖으로 노출됨: ${w.a} ↔ ${w.b}` });
  }
  return out;
}
function rebuildFieldWires() {
  G.fwires.clear();
  for (const w of S.fwires) {
    const r = fieldWirePoints(w); if (!r) continue;
    const m = tubeFrom(r.pts, w.color, WIRE_COLORS[w.color].size > 2 ? 2.2 : 1.8, r.rad);
    m.userData = { type: 'wire', id: w.id, panel: false };
    G.fwires.add(m);
  }
}

// ───────────────────────── 가이드(도면 치수 보조선) ─────────────────────────
function rebuildGuides() {
  G.guides.clear();
  if (!S.guide) return;
  const lineMat = new THREE.LineBasicMaterial({ color: 0xff5544, transparent: true, opacity: 0.85 });
  const rect = (x, y, w, h, z) => {
    const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]].map((q) => new THREE.Vector3(x + q[0], y + q[1], z));
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
  };
  if (S.stage === 'place') {
    for (const e of S.p.panel) {
      const g = socketGeometry(SOCKET_OF(e.id), e.w, e.h);
      G.guides.add(rect(e.x, e.y, g.w, g.h, PZ + 0.6));
      if (!S.placed[e.id]) { const lb = MD.labelPlane(e.id, Math.min(g.w - 4, 34), 10, { bg: null, fg: '#c0392b' }); lb.position.set(e.x, e.y, PZ + 0.7); G.guides.add(lb); }
    }
    // 행 중심 치수
    const rows = [...new Set(S.p.panel.map((e) => Math.round(e.y)))].sort((a, b) => b - a);
    rows.forEach((y) => { const lb = MD.labelPlane(`y=${y}`, 34, 9, { bg: '#fff3f0', fg: '#c0392b' }); lb.position.set(-222, y, PZ + 0.5); G.guides.add(lb); });
  }
  if (S.stage === 'pipe') {
    for (const b of S.p.board.boxes) {
      if (b.id === 'CB') continue;
      G.guides.add(rect(b.x, b.y, b.w, b.h, 0.8));
      if (!S.boxes[b.id]) {
        const name = b.kind === 'swbox' ? b.items.join('/') : b.kind === 'octbox' ? 'J' : b.id;
        const lb = MD.labelPlane(name, 110, 26, { bg: null, fg: '#c0392b' }); lb.position.set(b.x, b.y, 0.9); G.guides.add(lb);
      }
      const dl = MD.labelPlane(`(${Math.round(b.x)}, ${Math.round(b.y)})`, 132, 22, { bg: '#fff3f0', fg: '#c0392b' });
      dl.position.set(b.x, b.y - b.h / 2 - 16, 0.6); G.guides.add(dl);
    }
    const dash = new THREE.LineDashedMaterial({ color: 0xff5544, dashSize: 14, gapSize: 9 });
    for (const c of S.p.board.conduits) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.path.map((q) => new THREE.Vector3(q[0], q[1], 0.7))), dash);
      l.computeLineDistances(); G.guides.add(l);
      const m = pointAt(c.path, polyLen(c.path) / 2);
      const n = { PE: '①', CD: '②', CABLE: '③' }[c.type];
      const lb = MD.labelPlane(n, 36, 36, { bg: '#fff3f0', fg: '#c0392b' }); lb.position.set(m.x + 30, m.y + 30, 0.9); G.guides.add(lb);
    }
  }
}

function rebuildAll() { rebuildPanel(); rebuildWires(); rebuildBoard(); rebuildFieldWires(); rebuildGuides(); }

// ───────────────────────── 단계 전환 / 도구 패널 ─────────────────────────
function renderStages() {
  const nav = $('#stages'); nav.innerHTML = '';
  STAGES.forEach((st, i) => {
    const b = el('button', { onclick: () => setStage(st.id) });
    b.dataset.id = st.id;
    b.innerHTML = `<span class="step-num">${S.done[st.id] ? '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' : i + 1}</span><span>${st.name}</span>`;
    nav.appendChild(b);
  });
}
function overallPct() {
  if (!S.p) return 0;
  const pr = progress();
  const parts = [
    pr.placed / pr.total,
    pr.netState.filter((n) => n.ok).length / Math.max(1, pr.netState.length),
    (Object.keys(S.boxes).length + S.conduits.length) / Math.max(1, S.p.board.boxes.length - 1 + S.p.board.conduits.length),
    pr.fullState.filter(Boolean).length / Math.max(1, pr.fullState.length),
  ];
  const need = S.p.panel.filter((e) => DEVICE_OF(e.id));
  parts.push(need.filter((e) => S.inserted[e.id]).length / Math.max(1, need.length));
  return Math.round((parts.reduce((a, v) => a + Math.min(1, v), 0) / parts.length) * 100);
}
function updateCoach() {
  if (!S.p) return;
  const st = STAGES.find((x) => x.id === S.stage);
  $('#coachTitle').textContent = `공개문제 ${S.p.id}번 — ${S.p.title}`;
  $('#coachMsg').textContent = st ? st.coach : '';
  const pct = overallPct();
  $('#overallFill').style.width = pct + '%';
  $('#overallPct').textContent = pct + '%';
}
function setStage(id, instant) {
  if (S.sim && id !== 'run') stopSim();
  S.stage = id; S.tool = null; S.carry = null; S.sel = null; S.wireStart = null; S.hintWire = null; S.tester = null; S.redraw = null; S.via = []; S.wireCands = [];
  if (ghost) { scene.remove(ghost); ghost = null; }
  rubber.visible = false; selRing.visible = false; hintRings.forEach((r) => (r.visible = false));
  if (id === 'main') S.color = 'brown';
  if (id === 'ctrl') S.color = 'yellow';
  if (id === 'field') S.color = 'yellow';
  const st = STAGES.find((s) => s.id === id);
  setView(st.view, instant);
  // 입선 단계: 전선관 반투명
  rebuildBoard(); rebuildFieldWires(); rebuildGuides();
  G.motors.visible = id === 'run' || id === 'field' || id === 'pipe';
  if (id === 'run') startSim();
  refreshUI();
}

function progress() {
  const p = S.p, ref = S.ref;
  const placed = p.panel.filter((e) => S.placed[e.id]).length;
  // 제어판 net 완성도
  const uf = new UF();
  for (const w of S.pwires) uf.union(nodeOf(w.a), nodeOf(w.b));
  const poles = {}, hasPin = {};
  for (const w of S.pwires) for (const s of [w.a, w.b]) { const n = nodeOf(s); if (/^TB[56]\./.test(n)) (poles[uf.find(n)] = poles[uf.find(n)] || new Set()).add(n); }
  for (const net of p.nets) for (const x of net) if (isPanelPin(p, x)) hasPin[uf.find(x)] = true;
  const netState = p.nets.map((net, i) => {
    const pp = net.filter((x) => isPanelPin(p, x));
    const groups = new Set(net.filter((x) => !isPanelPin(p, x)).map((x) => boxOfField(p, devOf(x))));
    const roots = new Set(pp.map((x) => uf.find(x)));
    let ok;
    if (pp.length) ok = roots.size === 1 && (poles[[...roots][0]]?.size || 0) >= groups.size;
    else ok = Object.entries(poles).some(([r, s]) => !hasPin[r] && s.size >= groups.size); // 단자대만 거치는 회로(보호도체 등)
    return { ok, main: ref.colors[i] !== 'yellow' };
  });
  const full = new UF();
  for (const w of S.pwires.concat(S.fwires)) full.union(nodeOf(w.a), nodeOf(w.b));
  const fullState = p.nets.map((net) => new Set(net.map((x) => full.find(x))).size === 1);
  return { placed, total: p.panel.length, netState, fullState };
}

function refreshUI() {
  renderStages();
  document.querySelectorAll('#stages button').forEach((b) => { b.classList.toggle('active', b.dataset.id === S.stage); b.classList.toggle('done', !!S.done[b.dataset.id]); });
  updateCoach();
  renderTools(); renderInfo(S, { highlightNet, openPdf, openDiagram });
  if (S.dwgOpen) drawDiagram();
  buildHandles();
}

const TIPS = {
  place: ['기구 배치도의 치수대로 소켓·단자대·차단기·퓨즈홀더를 부착합니다 (허용오차 ±5mm).', '소켓(베이스)은 <b>홈이 아래</b>를 향하게 부착 — <kbd>R</kbd> 로 회전.', '소켓만 먼저 부착하고 릴레이·타이머 등 부품은 배선 완료 후 조립합니다.'],
  main: ['주회로 2.5㎟: <b>L1 갈색 · L2 흑색 · L3 회색</b>, 보호도체는 <b>녹색-황색</b>.', '퓨즈홀더 1차측도 2.5㎟(갈색/회색), 2차측부터 황색 1.5㎟.', '제어판 밖으로 나가는 선은 반드시 <b>TB5/TB6 단자대</b>를 거칩니다.', '한 단자에 전선은 <b>2가닥까지</b> (3가닥 이상 실격).'],
  ctrl: ['보조회로는 <b>황색 1.5㎟</b>.', '공통선(전원측·중성측)은 단자에서 단자로 건너가며 연결(2가닥 규칙).', '시퀀스 회로도의 접점을 소켓 핀 번호로 바꿔 결선합니다 (도면 서랍의 결선표 참고).'],
  check: ['육안검사 후 <b>벨테스트</b>: 두 단자를 차례로 클릭하면 도통 시 "삑" 소리가 납니다.', '부품을 꽂기 전이므로 접점은 열려 있습니다 — 전선으로 직접 이어진 구간만 울립니다.', '자동 채점으로 미연결·오접속·색상·가닥수 오류를 확인하세요.'],
  pipe: ['치수 기준점은 <b>제어함 중심</b>. 외관 허용오차 ±30mm.', '①PE 전선관 ②플렉시블(CD) ③케이블 — 종류를 도면대로.', '기구 접속부에서 <b>300mm 이내</b> 새들 고정 (직선 400mm 미만은 1개 가능). 부착한 새들은 끌어서 옮길 수 있습니다.', '커넥터도 끌어서 비어 있는 다른 접속부로 옮길 수 있습니다.', '박스·제어함 접속부엔 <b>커넥터</b> 사용, 단자대 접속부엔 커넥터 금지.'],
  field: ['TB5/TB6 <b>바깥쪽 나사</b> ↔ 작업판 기구 단자를 연결합니다.', '전원 TB1: L1·L2·L3·PE, 전동기 TB2/TB3: U·V·W·PE 순서.', '같은 박스 안 공통선은 기구 단자끼리 점퍼.'],
  assemble: ['배선이 끝난 소켓에 부품을 꽂습니다 (12P: MC·EOCR / 8P: 릴레이·타이머·FR·FLS).', '소켓 이름과 다른 부품을 꽂으면 오동작 — 이름을 확인하세요.', '퓨즈홀더에 퓨즈를 끼워야 제어회로에 전원이 공급됩니다.'],
  run: ['MCCB를 올려 전원을 투입하고 동작사항대로 시험합니다.', '푸시버튼은 누르고 있는 동안만 동작 (길게 누르기 지원).', '기능 자동 판정: 정답 회로와 수백 가지 조작 시나리오로 비교합니다.'],
};

function renderTools() {
  const t = $('#tools'); t.innerHTML = '';
  const st = STAGES.find((s) => s.id === S.stage);
  t.appendChild(el('h3', {}, st.name));
  const pr = progress();
  const add = (n) => t.appendChild(n);
  const btn = (text, fn, cls = '') => el('button', { textContent: text, onclick: fn, className: cls });
  const rowOf = (...bs) => { const r = el('div', { className: 'row' }); bs.forEach((b) => r.appendChild(b)); return r; };
  const bar = (v, tot, label) => { add(el('div', { className: 'muted' }, `${label} ${v}/${tot}`)); const p = el('div', { className: 'prog' }); const i = el('i'); i.style.width = `${tot ? (v / tot) * 100 : 0}%`; p.appendChild(i); add(p); };
  const guideBtn = () => btn(S.guide ? '가이드 숨기기' : '가이드 보기', () => { S.guide = !S.guide; rebuildGuides(); renderTools(); });

  if (S.stage === 'place') {
    bar(pr.placed, pr.total, '부착');
    const pal = el('div', { className: 'palette' });
    for (const e of S.p.panel) {
      const kind = SOCKET_OF(e.id);
      const nm = { '12P': '12P 소켓', '8P': '8P 소켓', TB20: '단자대 10P+10P', FUSE: '퓨즈홀더', MCCB: '배선용차단기' }[kind];
      const b = el('button', { innerHTML: `<b>${e.id}</b><br><span class="muted">${nm}</span>`, onclick: () => startCarry({ type: 'panelEl', id: e.id }) });
      if (S.placed[e.id]) b.classList.add('used');
      if (S.carry?.id === e.id) b.classList.add('sel');
      pal.appendChild(b);
    }
    add(pal);
    add(rowOf(guideBtn(), btn('자동 배치', autoPlace)));
    add(rowOf(btn('배치 검사', checkPlacement, 'primary')));
  } else if (S.stage === 'main' || S.stage === 'ctrl') {
    const isMain = S.stage === 'main';
    const list = pr.netState.filter((n) => n.main === isMain);
    bar(list.filter((n) => n.ok).length, list.length, isMain ? '주회로·접지 회로' : '보조회로');
    add(el('h4', {}, '전선 선택'));
    for (const [k, c] of Object.entries(WIRE_COLORS)) {
      const b = el('button', { className: 'colorbtn' + (S.color === k ? ' sel' : ''), innerHTML: `<span class="swatch" style="background:${c.css}"></span>${c.name}`, onclick: () => { S.color = k; renderTools(); } });
      add(b);
    }
    add(el('h4', {}, '배선 경로'));
    const setMode = (m) => { S.routeMode = m; localStorage.setItem('sew-route', m); cancelWire(); };
    add(rowOf(el('button', { textContent: '자동 정리', className: S.routeMode === 'auto' ? 'sel' : '', onclick: () => setMode('auto') }), el('button', { textContent: '직접 그리기', className: S.routeMode === 'manual' ? 'sel' : '', onclick: () => setMode('manual') })));
    if (S.routeMode === 'manual') add(el('div', { className: 'muted' }, '단자 클릭 → 제어판 위를 클릭해 꺾이는 점을 차례로 지정 → 끝 단자 클릭. <kbd>Backspace</kbd> 직전 점 취소, <kbd>Esc</kbd> 전체 취소. 선은 수평·수직으로 맞춰집니다.'));
    add(rowOf(btn('코치 힌트', () => showHint(isMain)), btn('자동 배선', () => autoWire(isMain))));
    add(rowOf(btn('선택 전선 삭제 (Del)', deleteSel), btn('이 단계 전선 지우기', () => clearWires(isMain))));
    candList(add);
    const sw = selWire();
    if (sw) {
      add(el('h4', {}, '선택한 전선 경로 수정'));
      add(el('div', { className: 'muted' }, `${sw.a} ↔ ${sw.b}<br>파란 손잡이를 끌면 그 구간이 평행 이동합니다. 초록 손잡이를 끌면 구간이 가운데에서 꺾이며 그쪽 절반만 이동합니다(꺾임 추가). 파란 손잡이를 <kbd>Alt</kbd>+클릭하면 그 구간의 꺾임이 삭제됩니다.`));
      const r = rowOf(btn('경로 다시 그리기', redrawSelected));
      if (sw.via) r.appendChild(btn('자동 경로로', autoRouteSelected));
      add(r);
    }
  } else if (S.stage === 'check') {
    add(el('div', { className: 'muted' }, S.tester ? `테스터 리드 1: <b>${S.tester}</b> → 두 번째 단자를 클릭` : '벨테스터: 단자 두 곳을 차례로 클릭'));
    add(rowOf(btn('자동 채점 (제어판)', () => gradeReport('panel'), 'primary')));
    add(rowOf(btn('주회로로', () => setStage('main')), btn('보조회로로', () => setStage('ctrl'))));
  } else if (S.stage === 'pipe') {
    const tot = S.p.board.boxes.length - 1;
    bar(Object.keys(S.boxes).length, tot, '기구(박스·단자대)');
    bar(S.conduits.length, S.p.board.conduits.length, '전선관·케이블');
    add(el('h4', {}, '기구 부착'));
    const pal = el('div', { className: 'palette' });
    for (const b of S.p.board.boxes) {
      if (b.id === 'CB') continue;
      const nm = b.kind === 'swbox' ? `컨트롤 박스<br><b>${b.items.join(' / ')}</b>` : b.kind === 'octbox' ? '<b>8각 박스</b> (J)' : `<b>${b.id}</b> 단자대 4P`;
      const x = el('button', { innerHTML: nm, onclick: () => startCarry({ type: 'box', id: b.id }) });
      if (S.boxes[b.id]) x.classList.add('used');
      if (S.carry?.id === b.id) x.classList.add('sel');
      pal.appendChild(x);
    }
    add(pal);
    add(el('h4', {}, '배관 도구 (기구 → 기구 순서로 클릭)'));
    for (const [k, c] of Object.entries(MD.CONDUIT)) add(el('button', { className: 'colorbtn' + (S.tool === k ? ' sel' : ''), innerHTML: `<span class="swatch" style="background:${c.css}"></span>${c.name}`, onclick: () => setTool(k) }));
    add(rowOf(el('button', { textContent: '새들 고정', className: S.tool === 'saddle' ? 'sel' : '', onclick: () => setTool('saddle') }), el('button', { textContent: '커넥터', className: S.tool === 'connector' ? 'sel' : '', onclick: () => setTool('connector') })));
    add(rowOf(guideBtn(), btn('자동 배관', autoPipe)));
    add(rowOf(btn('선택 삭제 (Del)', deleteSel), btn('배관 검사', () => gradeReport('pipe'), 'primary')));
    const sc = selConduit();
    if (sc) {
      add(el('h4', {}, '선택한 전선관 경로 수정'));
      add(el('div', { className: 'muted' }, `${MD.CONDUIT[sc.type].name}<br>파란 손잡이를 끌면 그 구간이 평행 이동합니다(끝 구간은 기구 가장자리 안에서). 초록 손잡이는 구간 가운데에 꺾임을 추가하고, 파란 손잡이를 <kbd>Alt</kbd>+클릭하면 꺾임이 삭제됩니다. 도면 경로에서 30mm 넘게 벗어나면 배관 검사에서 지적됩니다.`));
      if (sc.path) add(rowOf(btn('자동(도면) 경로로', () => { pushUndo(); delete sc.path; rebuildBoard(); rebuildFieldWires(); markSel(); refreshUI(); save(); })));
    }
  } else if (S.stage === 'field') {
    const done = pr.fullState.filter(Boolean).length;
    bar(done, pr.fullState.length, '전체 회로 완성');
    add(el('h4', {}, '전선 선택'));
    for (const [k, c] of Object.entries(WIRE_COLORS)) add(el('button', { className: 'colorbtn' + (S.color === k ? ' sel' : ''), innerHTML: `<span class="swatch" style="background:${c.css}"></span>${c.name}`, onclick: () => { S.color = k; renderTools(); } }));
    add(rowOf(btn('코치 힌트', () => showHint(null, true)), btn('자동 입선', autoField)));
    add(rowOf(btn('선택 전선 삭제 (Del)', deleteSel), btn('전체 채점', () => gradeReport('all'), 'primary')));
    candList(add);
    const fw = selFWire();
    if (fw) {
      add(el('h4', {}, '선택한 전선 경로 수정'));
      add(el('div', { className: 'muted' }, `${fw.a} ↔ ${fw.b}<br>파란 손잡이(경유점)를 끌어 옮기고, 초록 손잡이를 끌면 그 자리에 꺾임이 추가됩니다. 제어판 안쪽·박스 안쪽 곡선 구간도 가운데의 작은 초록 손잡이를 끌어 경로를 바꿀 수 있습니다. <kbd>Alt</kbd>+클릭으로 꺾임 삭제. 전선은 전선관·박스 안을 지나야 하며, 밖으로 나가면 채점에서 지적됩니다.`));
      const r = rowOf(btn('경로 다시 그리기', redrawSelected));
      if (fw.via) r.appendChild(btn('자동 경로로', autoRouteSelected));
      add(r);
    }
  } else if (S.stage === 'assemble') {
    const need = S.p.panel.filter((e) => DEVICE_OF(e.id));
    bar(need.filter((e) => S.inserted[e.id]).length, need.length, '조립');
    add(el('h4', {}, '부품 선택 → 소켓 클릭'));
    const counts = {};
    need.forEach((e) => { const k = DEVICE_OF(e.id); counts[k] = (counts[k] || 0) + 1; });
    const used = {};
    Object.values(S.inserted).forEach((k) => { used[k] = (used[k] || 0) + 1; });
    const pal = el('div', { className: 'palette' });
    for (const [k, n] of Object.entries(counts)) {
      const left = n - (used[k] || 0);
      const b = el('button', { innerHTML: `<b>${DEVICE_INFO[k].name}</b><br><span class="muted">남은 수량 ${left}</span>`, onclick: () => { S.tool = k; renderTools(); setHint(`${DEVICE_INFO[k].name}: 꽂을 소켓을 클릭하세요.`); } });
      if (left <= 0) b.classList.add('used');
      if (S.tool === k) b.classList.add('sel');
      pal.appendChild(b);
    }
    add(pal);
    add(rowOf(btn('자동 조립', autoAssemble), btn('모두 분리', () => { pushUndo(); S.inserted = {}; rebuildPanel(); refreshUI(); save(); })));
    add(el('div', { className: 'muted' }, '꽂힌 부품을 클릭하면 분리됩니다.'));
  } else if (S.stage === 'run') {
    renderRunTools(t);
  }
  const tip = el('div', { className: 'tip' }, '<b>작업 요령</b><ul>' + TIPS[S.stage].map((x) => `<li>${x}</li>`).join('') + '</ul>');
  add(tip);
  const hints = { place: '도구 카드에서 기구 선택 → 제어판 클릭으로 부착 · 드래그로 이동 · R 회전 · Del 삭제', main: '단자(나사)를 클릭 → 다른 단자 클릭으로 전선 연결 · Esc 취소 · 전선 클릭 후 Del 삭제', ctrl: '단자(나사)를 클릭 → 다른 단자 클릭으로 전선 연결 · Esc 취소 · 전선 클릭 후 Del 삭제', check: '단자 두 곳을 클릭해 도통을 확인하세요.', pipe: '기구를 부착하고, 배관 도구로 기구→기구를 클릭해 연결합니다. 드래그로 이동.', field: 'TB5/TB6 바깥 나사와 기구 단자를 클릭해 입선·결선합니다.', assemble: '부품을 선택하고 소켓을 클릭하세요.', run: '전원을 투입하고 스위치를 조작하세요. (3D의 버튼·셀렉터도 클릭 가능)' };
  setHint(hints[S.stage]);
}

function setTool(k) { S.tool = S.tool === k ? null : k; S.carry = null; S.wireStart = null; if (ghost) { scene.remove(ghost); ghost = null; } renderTools(); }

// ───────────────────────── 기구 배치 ─────────────────────────
function startCarry(c) {
  S.carry = c; S.tool = null; S.sel = null;
  if (ghost) scene.remove(ghost);
  if (c.type === 'panelEl') ghost = MD.buildPanelElement(refEl(c.id));
  else ghost = MD.buildBox(refBox(c.id), S.family);
  ghost.traverse((o) => { if (o.isMesh && o.material.visible !== false) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.55; o.castShadow = false; } o.userData = {}; });
  ghost.visible = false; scene.add(ghost);
  renderTools();
}
function placeAt(pt) {
  const c = S.carry; if (!c) return;
  pushUndo();
  if (c.type === 'panelEl') {
    const e = refEl(c.id), g = socketGeometry(SOCKET_OF(c.id), e.w, e.h);
    const x = clamp(snap(pt.x, 1), -200 + g.w / 2, 200 - g.w / 2), y = clamp(snap(pt.y, 1), -210 + g.h / 2, 210 - g.h / 2);
    S.placed[c.id] = { x, y, rot: S.placed[c.id]?.rot || 0 };
    rebuildPanel(); rebuildWires();
  } else {
    S.boxes[c.id] = { x: snap(pt.x, 5), y: snap(pt.y, 5) }; resetConduitPaths(c.id);
    rebuildBoard(); rebuildFieldWires();
  }
  S.carry = null; scene.remove(ghost); ghost = null;
  rebuildGuides(); refreshUI(); save();
}
const snap = (v, s) => Math.round(v / s) * s;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function autoPlace() {
  pushUndo();
  for (const e of S.p.panel) S.placed[e.id] = { x: e.x, y: e.y, rot: 0 };
  rebuildPanel(); rebuildWires(); rebuildGuides(); refreshUI(); save();
}
function placementIssues() {
  const out = [];
  for (const e of S.p.panel) {
    const pl = S.placed[e.id];
    if (!pl) { out.push({ sev: 'fail', msg: `${e.id} 미부착` }); continue; }
    const dx = Math.abs(pl.x - e.x), dy = Math.abs(pl.y - e.y);
    if (dx > 5 || dy > 5) out.push({ sev: 'warn', msg: `${e.id} 위치 오차 (Δx ${dx.toFixed(0)}, Δy ${dy.toFixed(0)}mm) — 허용 ±5mm` });
    if (pl.rot && /P$/.test(SOCKET_OF(e.id))) out.push({ sev: 'fail', msg: `${e.id} 소켓 방향 불량 — 홈이 아래를 향해야 합니다` });
  }
  return out;
}
const COACH_WHY = [
  [/미부착|미완성|누락/, '아직 붙이거나 잇지 않은 부분이 있어요. 목록의 첫 항목부터 하나씩 처리해 보세요.'],
  [/위치 오차|경로 오차/, '치수가 허용 범위를 벗어났어요. 도면 서랍의 배치도에서 기준 치수를 확인하고 끌어다 맞춰 보세요.'],
  [/방향 불량/, '소켓 홈이 아래를 향해야 해요. 기구를 선택하고 R 키로 회전해 보세요.'],
  [/새들/, '새들은 기구 접속부에서 300mm 이내에 있어야 해요. 새들을 끌어 위치를 옮겨 보세요.'],
  [/커넥터/, '박스·제어함 접속부에는 커넥터가 필요하고, 단자대 접속부에는 쓰면 안 돼요.'],
  [/오접속/, '다른 회로끼리 이어진 곳이 있어요. 결선표에서 같은 줄끼리만 연결됐는지 대조해 보세요.'],
  [/종류 상이/, '배관 종류가 도면과 달라요. ①PE ②CD ③케이블 표시를 확인해 보세요.'],
];
function coachNote(issues) {
  const msgs = [...new Set(issues.map((i) => (COACH_WHY.find(([re]) => re.test(i.msg)) || [])[1]).filter(Boolean))].slice(0, 3);
  return msgs.length ? `<div class="coach-note"><b>Muse 코치</b><br>${msgs.join('<br>')}</div>` : '';
}
function celebrate(title, body, nextId) {
  const colors = ['#f0644a', '#f2a93b', '#1f7a72', '#31599e', '#f2d21b'];
  const confetti = Array.from({ length: 36 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(i % 12) * 0.07}s;transform:rotate(${i * 47}deg)"></i>`).join('');
  const next = STAGES.find((x) => x.id === nextId);
  showModal(`<div class="confetti">${confetti}</div><div class="celebrate"><div class="badge"><svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg></div><h3>${title}</h3><p>${body}</p>${next ? `<button class="next-stage-btn" data-next="${next.id}">다음 단계 · ${next.name}</button>` : ''}</div>`);
  const b = document.querySelector('.next-stage-btn');
  if (b) b.onclick = () => { $('#modal').classList.add('hidden'); setStage(b.dataset.next); };
}
function checkPlacement() {
  const is = placementIssues();
  S.done.place = is.length === 0;
  if (!is.length) celebrate('기구 부착 완료!', '모든 기구가 치수(±5mm)와 방향에 맞게 부착됐어요. 이제 주회로부터 배선해요.', 'main');
  else showModal(`<div class="report"><h3>기구 부착 검사</h3><ul>${is.map((i) => `<li class="${i.sev === 'fail' ? 'bad' : 'warn'}">${i.msg}</li>`).join('')}</ul>${coachNote(is)}</div>`);
  refreshUI(); save();
}

// ───────────────────────── 배선 ─────────────────────────
function wireCount(sid) { return S.pwires.concat(S.fwires).filter((w) => w.a === sid || w.b === sid).length; }
function innerScrew(sid) { const m = /^(TB[56])\.\d+:(a|b)$/.exec(sid); if (!m) return null; return (m[1] === 'TB5') === (m[2] === 'b'); }

function clickScrew(sid) {
  const st = S.stage;
  if (st === 'check') return testerClick(sid);
  const field = st === 'field';
  if (!field && st !== 'main' && st !== 'ctrl') return;
  const panelS = isPanelScrew(sid), inner = innerScrew(sid);
  if (!field) {
    if (!panelS) return toast('작업판 기구 결선은 입선·결선 단계에서 합니다', 'bad');
    if (inner === false) return toast('단자대 바깥쪽 나사는 외부 인출용입니다 — 안쪽 나사에 결선하세요', 'bad');
  } else {
    if (panelS && inner === null) return toast('제어판 밖으로 인출되는 배선은 단자대(TB5/TB6)를 거쳐야 합니다', 'bad');
    if (panelS && inner === true) return toast('외부 인출선은 단자대 바깥쪽 나사에 접속하세요', 'bad');
  }
  if (S.redraw) {
    const w = (field ? S.fwires : S.pwires).find((x) => x.id === S.redraw);
    if (!w || sid !== w.b) return toast(`끝 단자 ${w ? w.b : ''} 를 클릭하세요`, 'bad');
    pushUndo(); w.via = S.via.slice();
    if (field) {
      S.redraw = null; S.via = []; S.wireStart = null; selRing.visible = false; rubber.visible = false; hintRings.forEach((r) => (r.visible = false));
      remeshFWire(w); S.sel = { type: 'wire', id: w.id }; markSel(); refreshUI(); save();
      return;
    }
    tidyVia(w);
    S.redraw = null; S.via = []; S.wireStart = null; selRing.visible = false; rubber.visible = false; hintRings.forEach((r) => (r.visible = false));
    remeshWire(w); S.sel = { type: 'wire', id: w.id }; markSel(); refreshUI(); save();
    return;
  }
  if (!S.wireStart) {
    if (wireCount(sid) >= 2) return toast('한 단자에 3가닥 이상 접속 금지 (실격 사유)', 'bad');
    S.wireStart = sid; S.via = []; placeRing(selRing, sid); setHint(!field && S.routeMode === 'manual' ? `${sid} 선택됨 → 제어판을 클릭해 경로를 그리고, 끝 단자를 클릭 (Backspace 직전 점 취소 · Esc 취소)` : `${sid} 선택됨 → 연결할 단자를 클릭 (Esc 취소)`); return;
  }
  if (S.wireStart === sid) { cancelWire(); return; }
  if (wireCount(sid) >= 2) return toast('한 단자에 3가닥 이상 접속 금지 (실격 사유)', 'bad');
  if (field && isPanelScrew(S.wireStart) && panelS) return toast('단자대끼리의 외부 점퍼는 사용하지 않습니다', 'bad');
  const w = { id: S.seq++, a: S.wireStart, b: sid, color: S.color };
  if (!field && S.routeMode === 'manual') w.via = S.via.slice();
  S.via = [];
  if (field) {
    const r0 = fieldWireRoutable(w);
    if (!r0) return toast('해당 기구까지 배관이 연결되어 있지 않습니다 — 배관 단계를 먼저 완료하세요', 'bad');
  }
  pushUndo();
  if (field) { S.fwires.push(w); rebuildFieldWires(); } else { S.pwires.push(w); addPanelWireMesh(w); }
  S.wireStart = null; selRing.visible = false; rubber.visible = false;
  if (S.hintWire) S.hintWire = null, hintRings.forEach((r) => (r.visible = false));
  refreshUI(); save();
}
function fieldWireRoutable(w) {
  const pa = isPanelScrew(w.a), pb = isPanelScrew(w.b);
  const need = (sid) => { const b = screwIndex.get(sid)?.userData.box; return b ? !!routeToCB(b) : true; };
  if (pa !== pb) return need(pa ? w.b : w.a);
  const ba = screwIndex.get(w.a)?.userData.box, bb = screwIndex.get(w.b)?.userData.box;
  if (ba === bb) return true;
  return need(w.a) && need(w.b);
}
function cancelWire() { if (S.redraw) { S.redraw = null; hintRings.forEach((r) => (r.visible = false)); } S.via = []; S.wireStart = null; selRing.visible = false; rubber.visible = false; renderTools(); }
function placeRing(ring, sid) {
  const p = screwPos(sid); if (!p) { ring.visible = false; return; }
  ring.position.set(p.x, p.y, p.z + 1.5); ring.visible = true;
}
function deleteSel() {
  const s = S.sel; if (!s) return toast('삭제할 대상을 먼저 클릭하세요');
  pushUndo();
  if (s.type === 'wire') { S.pwires = S.pwires.filter((w) => w.id !== s.id); S.fwires = S.fwires.filter((w) => w.id !== s.id); rebuildWires(); rebuildFieldWires(); }
  else if (s.type === 'panelEl') {
    delete S.placed[s.id]; delete S.inserted[s.id];
    const own = (sid) => { const d = devOf(sid); return d === s.id || (s.id === 'F' && /^F[12]$/.test(d)); };
    S.pwires = S.pwires.filter((w) => !own(w.a) && !own(w.b)); S.fwires = S.fwires.filter((w) => !own(w.a) && !own(w.b));
    rebuildPanel(); rebuildWires(); rebuildFieldWires();
  } else if (s.type === 'box') {
    delete S.boxes[s.id];
    S.conduits = S.conduits.filter((c) => c.from !== s.id && c.to !== s.id);
    const items = new Set([s.id, ...(refBox(s.id).items || [])]);
    S.fwires = S.fwires.filter((w) => !items.has(devOf(w.a)) && !items.has(devOf(w.b)));
    rebuildBoard(); rebuildFieldWires();
  } else if (s.type === 'conduit') { S.conduits = S.conduits.filter((c) => c.id !== s.id); rebuildBoard(); rebuildFieldWires(); }
  else if (s.type === 'saddle') { const c = S.conduits.find((c) => c.id === s.id); c.saddles = c.saddles.filter((d) => Math.abs(d - s.d) > 0.5); rebuildBoard(); }
  else if (s.type === 'connector') { const c = S.conduits.find((c) => c.id === s.id); c.conn[s.end] = false; rebuildBoard(); }
  S.sel = null; rebuildGuides(); refreshUI(); save();
}
function clearWires(isMain) {
  pushUndo();
  const mainColor = (w) => w.color !== 'yellow';
  S.pwires = S.pwires.filter((w) => mainColor(w) !== isMain);
  rebuildWires(); refreshUI(); save();
}
function refPanelWires(isMain) { return S.ref.panel.filter((w) => (w.color !== 'yellow') === isMain); }
function autoWire(isMain) {
  if (Object.keys(S.placed).length < S.p.panel.length) return toast('먼저 ① 기구 부착을 완료하세요', 'bad');
  pushUndo();
  S.pwires = S.pwires.filter((w) => (w.color !== 'yellow') !== isMain);
  for (const w of refPanelWires(isMain)) S.pwires.push({ id: S.seq++, a: w.a, b: w.b, color: w.color });
  rebuildWires(); refreshUI(); save();
  toast(`${isMain ? '주회로' : '보조회로'} 기준 배선을 적용했습니다`, 'ok');
}
function autoField() {
  if (S.conduits.length < S.p.board.conduits.length) return toast('먼저 ⑤ 배관을 완료하세요', 'bad');
  pushUndo(); S.fwires = [];
  for (const w of S.ref.field) S.fwires.push({ id: S.seq++, a: w.a, b: w.b, color: w.color });
  rebuildFieldWires(); refreshUI(); save();
  toast('기준 입선·결선을 적용했습니다 (제어판 배선이 기준 단자대 번호와 같을 때 정상 동작)', 'ok');
}
function showHint(isMain, field) {
  const uf = new UF();
  for (const w of S.pwires.concat(S.fwires)) uf.union(nodeOf(w.a), nodeOf(w.b));
  const list = field ? S.ref.field : refPanelWires(isMain);
  const w = list.find((w) => uf.find(nodeOf(w.a)) !== uf.find(nodeOf(w.b)) && screwIndex.has(w.a) && screwIndex.has(w.b));
  if (!w) return toast(field ? '모든 기준 결선이 연결되었습니다' : '이 단계의 기준 배선이 모두 연결되었습니다', 'ok');
  // 3단계 점진 공개: 방향 → 한쪽 끝 → 정답 표시 (같은 전선에서 반복 클릭 시 단계 상승)
  const key = w.a + '|' + w.b;
  S.hintLevel = S.hintKey === key ? Math.min(3, (S.hintLevel || 1) + 1) : 1;
  S.hintKey = key;
  S.hintWire = w; S.color = w.color;
  hintRings.forEach((r) => (r.visible = false));
  if (S.hintLevel === 1) {
    setHint(`코치 힌트 1/3 — 다음은 <b>${WIRE_COLORS[w.color].name}</b> 전선이에요. <b>${devOf(w.a)}</b> 쪽에서 출발하는 회로를 살펴보세요. 한 번 더 누르면 한쪽 끝을 알려줄게요.`);
  } else if (S.hintLevel === 2) {
    placeRing(hintRings[0], w.a);
    setHint(`코치 힌트 2/3 — 한쪽 끝은 <b>${w.a}</b> 입니다. 반대쪽을 찾아보세요. 한 번 더 누르면 정답을 보여줄게요.`);
  } else {
    placeRing(hintRings[0], w.a); placeRing(hintRings[1], w.b);
    setHint(`코치 힌트 3/3 — <b>${w.a}</b> ↔ <b>${w.b}</b> 를 ${WIRE_COLORS[w.color].name}로 연결하세요.`);
  }
  renderTools();
}
function highlightNet(i) {
  const net = S.p.nets[i];
  const ids = net.filter((p) => screwIndex.has(p));
  S.pulse = { ids, t0: performance.now() };
  setHint(`회로 ${i + 1}: ${net.join(' · ')}`);
}

// ───────────────────────── 벨테스트 ─────────────────────────
function testerClick(sid) {
  if (!S.tester) { S.tester = sid; placeRing(selRing, sid); renderTools(); return; }
  const a = S.tester; S.tester = null; selRing.visible = false;
  const sim = makeSim(); sim.power = false; sim.settle();
  const r = sim._solve();
  const ok = r.uf.find(nodeOf(a)) === r.uf.find(nodeOf(sid));
  if (ok) beep(1800, 0.25); else beep(180, 0.12);
  toast(`${a} ↔ ${sid} : ${ok ? '도통 (삑—)' : '불통'}`, ok ? 'ok' : 'bad');
  renderTools();
}

// ───────────────────────── 배관 ─────────────────────────
function clickBoxForConduit(id) {
  if (!S.wireStart) { S.wireStart = id; setHint(`${id} 선택됨 → 연결할 기구를 클릭 (Esc 취소)`); return; }
  if (S.wireStart === id) { S.wireStart = null; return; }
  const a = S.wireStart, b = id; S.wireStart = null;
  if (S.conduits.some((c) => (c.from === a && c.to === b) || (c.from === b && c.to === a))) return toast('이미 연결된 구간입니다', 'bad');
  pushUndo();
  S.conduits.push({ id: S.seq++, from: a, to: b, type: S.tool, saddles: [], conn: { from: false, to: false } });
  rebuildBoard(); rebuildFieldWires(); refreshUI(); save();
}
function autoPipe() {
  pushUndo();
  for (const b of S.p.board.boxes) if (b.id !== 'CB') S.boxes[b.id] = { x: b.x, y: b.y };
  S.conduits = S.p.board.conduits.map((c) => {
    const L = polyLen(c.path), bends = c.path.length - 2;
    const kind = (id) => (id === 'CB' ? 'controlbox' : refBox(id).kind);
    const saddles = bends === 0 && L < 400 ? [L / 2] : [Math.min(150, L / 3), L - Math.min(150, L / 3)];
    return { id: S.seq++, from: c.from, to: c.to, type: c.type, saddles, conn: { from: kind(c.from) !== 'tb', to: kind(c.to) !== 'tb' } };
  });
  rebuildBoard(); rebuildFieldWires(); rebuildGuides(); refreshUI(); save();
}
function pipeIssues() {
  const out = []; let over50 = 0, over100 = 0;
  for (const b of S.p.board.boxes) {
    if (b.id === 'CB') continue;
    const u = S.boxes[b.id];
    const nm = b.kind === 'swbox' ? `박스(${b.items.join('/')})` : b.kind === 'octbox' ? '8각 박스' : b.id;
    if (!u) { out.push({ sev: 'fail', msg: `${nm} 미부착` }); continue; }
    const d = Math.max(Math.abs(u.x - b.x), Math.abs(u.y - b.y));
    if (d > 100) { over100++; out.push({ sev: 'fail', msg: `${nm} 위치 오차 ${d.toFixed(0)}mm (±100 초과)` }); }
    else if (d > 50) { over50++; out.push({ sev: 'fail', msg: `${nm} 위치 오차 ${d.toFixed(0)}mm (±50 초과)` }); }
    else if (d > 30) out.push({ sev: 'warn', msg: `${nm} 위치 오차 ${d.toFixed(0)}mm (허용 ±30)` });
  }
  const kind = (id) => (id === 'CB' ? 'controlbox' : refBox(id).kind);
  const nameOf = (id) => (id === 'CB' ? '제어함' : kind(id) === 'swbox' ? `박스(${refBox(id).items.join('/')})` : kind(id) === 'octbox' ? '8각 박스' : id);
  for (const r of S.p.board.conduits) {
    const c = S.conduits.find((c) => (c.from === r.from && c.to === r.to) || (c.from === r.to && c.to === r.from));
    const label = `${nameOf(r.from)} ↔ ${nameOf(r.to)}`;
    if (!c) { out.push({ sev: 'fail', msg: `배관 누락: ${label} (${MD.CONDUIT[r.type].name})` }); continue; }
    if (c.type !== r.type) out.push({ sev: 'fail', msg: `배관 종류 상이: ${label} — ${MD.CONDUIT[c.type].name} → 도면은 ${MD.CONDUIT[r.type].name}` });
    if (!c._pts) continue;
    if (c.path) { // 직접 수정한 경로: 도면 경로와의 최대 편차
      const auto = conduitAuto(c), dev = auto ? pathDeviation(c._pts, auto) : 0;
      if (dev > 100) { over100++; out.push({ sev: 'fail', msg: `배관 경로 오차 ${dev.toFixed(0)}mm: ${label} (±100 초과)` }); }
      else if (dev > 50) { over50++; out.push({ sev: 'fail', msg: `배관 경로 오차 ${dev.toFixed(0)}mm: ${label} (±50 초과)` }); }
      else if (dev > 30) out.push({ sev: 'warn', msg: `배관 경로 오차 ${dev.toFixed(0)}mm: ${label} (허용 ±30)` });
    }
    const L = c._len, bends = c._pts.length - 2, sd = c.saddles || [];
    if (bends === 0 && L < 400) { if (sd.length < 1) out.push({ sev: 'fail', msg: `새들 누락: ${label} (1개 이상)` }); }
    else {
      if (!sd.some((d) => d <= 300)) out.push({ sev: 'fail', msg: `새들 누락: ${label} — ${nameOf(c.from)} 접속부 300mm 이내` });
      if (!sd.some((d) => L - d <= 300)) out.push({ sev: 'fail', msg: `새들 누락: ${label} — ${nameOf(c.to)} 접속부 300mm 이내` });
    }
    for (const end of ['from', 'to']) {
      const k = kind(c[end]), on = !!c.conn?.[end];
      if (k === 'tb' && on) out.push({ sev: 'fail', msg: `커넥터 불필요: ${label} — 단자대(${c[end]}) 접속부에는 커넥터 금지` });
      if (k !== 'tb' && !on) out.push({ sev: 'fail', msg: `커넥터 누락: ${label} — ${nameOf(c[end])} 접속부` });
    }
  }
  for (const c of S.conduits) if (!S.p.board.conduits.some((r) => (c.from === r.from && c.to === r.to) || (c.from === r.to && c.to === r.from))) out.push({ sev: 'fail', msg: `도면에 없는 배관: ${nameOf(c.from)} ↔ ${nameOf(c.to)}` });
  if (over100 >= 1 || over50 >= 3) out.unshift({ sev: 'fail', msg: `실격 기준 해당: ±50mm 초과 ${over50 + over100}개소 / ±100mm 초과 ${over100}개소` });
  return out;
}

// ───────────────────────── 부품 조립 ─────────────────────────
function clickSocket(id) {
  if (S.stage !== 'assemble') return;
  const want = DEVICE_OF(id); if (!want) return toast('이 기구에는 조립할 부품이 없습니다');
  if (S.inserted[id]) { pushUndo(); delete S.inserted[id]; rebuildPanel(); refreshUI(); save(); return; }
  const k = S.tool; if (!k) return toast('도구 카드에서 부품을 먼저 선택하세요');
  const sockOf = { MC: '12P', EOCR: '12P', RELAY: '8P', TIMER: '8P', FR: '8P', FLS: '8P', FUSE: 'FUSE' };
  if (sockOf[k] !== SOCKET_OF(id)) return toast(`${DEVICE_INFO[k].name}은(는) 이 소켓(${SOCKET_OF(id)})에 맞지 않습니다`, 'bad');
  pushUndo(); S.inserted[id] = k;
  if (k !== want) toast(`주의: ${id} 소켓에 ${DEVICE_INFO[k].name}을(를) 꽂았습니다 (도면과 다름)`, 'bad');
  rebuildPanel(); refreshUI(); save();
}
function autoAssemble() { pushUndo(); for (const e of S.p.panel) { const k = DEVICE_OF(e.id); if (k && S.placed[e.id]) S.inserted[e.id] = k; } rebuildPanel(); refreshUI(); save(); }

// ───────────────────────── 채점 ─────────────────────────
function makeSim(assumeDevices) {
  const ins = assumeDevices ? new Map(S.p.panel.filter((e) => DEVICE_OF(e.id)).map((e) => [e.id, DEVICE_OF(e.id)])) : new Map(Object.entries(S.inserted));
  const present = new Set(Object.keys(S.boxes).flatMap((id) => refBox(id)?.items || []));
  const sim = new CircuitSim(S.p, { inserted: ins, fieldPresent: assumeDevices ? null : present });
  sim.setWires(S.pwires.concat(S.fwires));
  return sim;
}
function gradeReport(scope) {
  const sect = [];
  const li = (arr) => (arr.length ? '<ul>' + arr.map((i) => `<li class="${i.sev === 'fail' ? 'bad' : i.sev === 'warn' ? 'warn' : 'ok'}">${i.msg}</li>`).join('') + '</ul>' : '<p class="ok">✔ 이상 없음</p>');
  let fails = 0;
  const pl = placementIssues(); fails += pl.filter((i) => i.sev === 'fail').length;
  sect.push(`<h4>기구 부착</h4>${li(pl)}`);
  const wires = S.pwires.concat(S.fwires);
  const st = structuralCheck(S.p, wires, S.ref).concat(manualRouteIssues()); fails += st.filter((i) => i.sev === 'fail').length;
  const pr = progress();
  const pn = pr.netState.map((n, i) => (n.ok ? null : { sev: 'fail', msg: `제어판 회로 미완성: ${S.p.nets[i].filter((x) => isPanelPin(S.p, x)).join(' · ') || S.p.nets[i].join(' · ')}${S.p.nets[i].some((x) => !isPanelPin(S.p, x)) ? ' → 단자대' : ''}` })).filter(Boolean);
  const mix = netDiff(S.p, wires, S.ref).filter((h) => h.startsWith('오접속')).map((m) => ({ sev: 'fail', msg: m }));
  fails += pn.length + mix.length;
  sect.push(`<h4>제어판 배선 (${pr.netState.filter((n) => n.ok).length}/${pr.netState.length} 회로)</h4>${li([...st, ...mix, ...pn].slice(0, 30))}`);
  if (scope !== 'panel') {
    const pi = pipeIssues(); fails += pi.filter((i) => i.sev === 'fail').length;
    sect.push(`<h4>배관</h4>${li(pi)}`);
  }
  if (scope === 'all') {
    const nd = netDiff(S.p, wires, S.ref).filter((h) => h.startsWith('미연결')).map((m) => ({ sev: 'fail', msg: m })).concat(fieldRouteIssues());
    fails += nd.length;
    sect.push(`<h4>입선·결선 (${pr.fullState.filter(Boolean).length}/${pr.fullState.length} 회로)</h4>${li(nd.slice(0, 30))}`);
    const cmp = compareFunction(S.p, wires, S.ref.panel.concat(S.ref.field), { runs: 150 });
    if (!cmp.ok) fails++;
    sect.push(`<h4>동작 판정 (정답 회로와 150개 시나리오 비교)</h4>${cmp.ok ? '<p class="ok">✔ 모든 시나리오에서 정답 회로와 동일하게 동작합니다.</p>' : '<ul>' + cmp.mismatches.map((m) => `<li class="bad">조작 순서: ${m.log.join(' → ')}<br><span class="muted">내 작품: ${fmtSnap(m.user)}<br>정답: ${fmtSnap(m.ref)}</span></li>`).join('') + '</ul>'}`);
    S.done.field = fails === 0;
  }
  if (scope === 'pipe') {
    const pi = pipeIssues(); S.done.pipe = pi.every((i) => i.sev !== 'fail');
    if (S.done.pipe && !pi.length) celebrate('배관 완료!', '박스 위치·배관 종류·새들·커넥터까지 도면대로예요. 이제 전선을 입선해요.', 'field');
    else showModal(`<div class="report"><h3>배관 검사</h3>${sect[2]}${coachNote(pi)}</div>`);
    refreshUI(); save(); return;
  }
  if (scope === 'panel') { S.done.main = pr.netState.every((n) => !n.main || n.ok); S.done.ctrl = pr.netState.every((n) => n.main || n.ok); S.done.check = fails === 0; }
  if (scope === 'all' && fails === 0) { S.done.assemble = true; S.done.run = true; }
  const allIssues = [...pl, ...st, ...mix, ...pn];
  if (fails === 0 && scope === 'panel') celebrate('제어판 배선 합격!', '주회로·보조회로가 모두 연결됐어요. 이제 작업판 배관으로 넘어가요.', 'pipe');
  else if (fails === 0 && scope === 'all') celebrate('합격 수준입니다!', `공개문제 ${S.p.id}번, 정답 회로와 동일하게 동작해요. 정말 잘했어요.`, null);
  else showModal(`<div class="report"><h3>채점 결과 — 공개문제 ${S.p.id}번</h3><p class="score ${fails ? 'bad' : 'ok'}">${fails ? `지적 사항 ${fails}건` : '합격 수준입니다'}</p>${sect.join('')}${coachNote(allIssues)}</div>`);
  refreshUI(); save();
}
function fmtSnap(s) {
  const [l, m] = s.split('|');
  const on = l.split(',').filter((x) => x.endsWith(':1')).map((x) => x.split(':')[0]).join(' ') || '없음';
  const mt = (m || '').split(',').map((x) => x.replace('TB2', 'M1').replace('TB3', 'M2').replace('fwd', '정회전').replace('rev', '역회전').replace('off', '정지').replace('single', '결상')).join(' ');
  return `여자/점등: ${on} / ${mt}${s.includes('FAULT') ? ' / 사고(단락)' : ''}`;
}

// ───────────────────────── 동작 시험 ─────────────────────────
const buzzer = new Buzzer();
function startSim() { S.sim = makeSim(false); S.sim.settle(); updateSimVisual(); }
function stopSim() { buzzer.set(false); S.sim = null; updateSimVisual(); }
function renderRunTools(t) {
  const sim = S.sim; if (!sim) return;
  const add = (n) => t.appendChild(n);
  const b = el('button', { className: 'primary', textContent: sim.power ? '■ MCCB 내림 (전원 차단)' : '▶ MCCB 올림 (전원 투입)', onclick: () => { sim.fault = null; sim.power = !sim.power; if (!sim.power) { sim.eocrTrip = false; } sim.settle(); if (sim.fault) toast(sim.fault, 'bad'); renderTools(); } });
  b.style.width = '100%'; b.style.padding = '10px'; add(b);
  if (sim.fault) add(el('div', { className: 'tip', style: 'border-color:var(--bad)' }, `⚠ ${sim.fault}`));
  const miss = S.p.panel.filter((e) => DEVICE_OF(e.id) && !S.inserted[e.id]).map((e) => e.id);
  if (miss.length) add(el('div', { className: 'tip' }, `미조립 부품: ${miss.join(', ')} — 부품 조립 단계를 확인하세요.`));
  add(el('h4', {}, '조작'));
  const ctl = el('div', { className: 'ctl' });
  const devs = new Set(S.p.board.boxes.flatMap((x) => x.items || []));
  for (const pb of ['PB0', 'PB1', 'PB2']) {
    if (!devs.has(pb)) continue;
    const x = el('button', { textContent: pb, className: pb === 'PB0' ? 'pb-red' : 'pb-green' });
    const set = (v) => { sim.inputs[pb] = v; sim.settle(); x.classList.toggle('active', v); };
    x.onpointerdown = () => set(true); x.onpointerup = x.onpointerleave = () => { if (sim.inputs[pb]) set(false); };
    ctl.appendChild(x);
  }
  if (devs.has('SS')) ctl.appendChild(el('button', { id: 'ssBtn', textContent: `SS: ${sim.inputs.SS === 'A' ? '자동(A)' : '수동(M)'}`, onclick: (e) => { sim.inputs.SS = sim.inputs.SS === 'A' ? 'M' : 'A'; sim.settle(); e.target.textContent = `SS: ${sim.inputs.SS === 'A' ? '자동(A)' : '수동(M)'}`; } }));
  if (S.family === 'B') for (const L of ['LS1', 'LS2']) ctl.appendChild(el('button', { textContent: `${L}: ${sim.inputs[L] ? '감지' : '해제'}`, onclick: (e) => { sim.inputs[L] = !sim.inputs[L]; sim.settle(); e.target.textContent = `${L}: ${sim.inputs[L] ? '감지' : '해제'}`; e.target.classList.toggle('active', sim.inputs[L]); } }));
  ctl.appendChild(el('button', { textContent: 'EOCR 과부하', onclick: () => { if (!sim.power) return toast('전원을 먼저 투입하세요'); sim.eocrTrip = true; sim.settle(); toast('EOCR 트립'); } }));
  ctl.appendChild(el('button', { textContent: 'EOCR 리셋', onclick: () => { sim.eocrTrip = false; sim.settle(); } }));
  add(ctl);
  if (S.family === 'A') {
    add(el('h4', {}, '수조 수위 (플로트레스 전극)'));
    const r = el('div', { className: 'row' });
    ['낮음(E3)', '중간(E2)', '높음(E1)'].forEach((nm, i) => r.appendChild(el('button', { textContent: nm, className: sim.inputs.level === i ? 'sel' : '', onclick: () => { sim.inputs.level = i; sim.settle(); renderTools(); } })));
    add(r);
  }
  add(el('h4', {}, '설정 시간'));
  const r2 = el('div', { className: 'row' });
  const ti = el('input', { type: 'number', value: sim.settings.timer, min: 1, max: 30, step: 1, style: 'width:60px', onchange: (e) => { sim.settings.timer = +e.target.value || 3; } });
  const fi = el('input', { type: 'number', value: sim.settings.flicker, min: 0.5, max: 10, step: 0.5, style: 'width:60px', onchange: (e) => { sim.settings.flicker = +e.target.value || 1; } });
  r2.append('타이머 ', ti, ' 초'); if (S.family === 'A') r2.append('  플리커 ', fi, ' 초'); add(r2);
  add(el('h4', {}, '상태'));
  add(el('div', { className: 'state', id: 'simState' }));
  add(el('div', { className: 'row' }, ''));
  const g = el('button', { className: 'primary', textContent: '기능 자동 판정 · 전체 채점', onclick: () => gradeReport('all') }); g.style.width = '100%'; add(g);
}
function updateSimVisual() {
  const sim = S.sim;
  const loads = sim?.loads || {}, motors = sim?.motors || {};
  for (const [id, g] of Object.entries(S.boxObj || {})) {
    for (const [it, part] of Object.entries(g.userData.parts)) {
      if (part.userData.lamp) { const on = !!loads[it]; part.userData.lamp.material.emissiveIntensity = on ? 2.2 : 0.03; part.userData.lamp.material.opacity = on ? 1 : 0.85; part.userData.light.intensity = on ? 9000 : 0; }
      if (part.userData.cap) part.userData.cap.position.z = sim?.inputs[it] ? 4.5 : 8;
      if (part.userData.knob) part.userData.knob.rotation.z = sim?.inputs.SS === 'A' ? -0.7 : 0.7;
    }
  }
  for (const d of G.devices.children) {
    const st = sim?.dev[d.userData.socket];
    if (d.userData.led) { const on = !!st?.on; d.userData.led.material.emissive.setHex(on ? 0xff2200 : 0); d.userData.led.material.color.setHex(on ? 0xff5533 : 0x331111); }
    if (d.userData.plunger) d.userData.plunger.position.z = d.userData.pz - (st?.on ? 3.5 : 0);
  }
  for (const g of G.panelEls.children) if (g.userData.lever) g.userData.lever.position.y = sim?.power ? 6 : -4;
  buzzer.set(!!loads.BZ);
  const box = $('#simState');
  if (box && sim) {
    const items = [];
    for (const e of S.p.panel) if (DEVICE_OF(e.id) && e.id !== 'F') items.push([e.id, !!sim.dev[e.id]?.on, '']);
    for (const d of ['RL', 'GL', 'YL', 'WL', 'BZ']) if (d in loads) items.push([d, !!loads[d], FIELD_DEV[d].color ? '#' + FIELD_DEV[d].color.toString(16).padStart(6, '0') : '#ff9a3c']);
    items.push(['M1', motors.TB2 && motors.TB2 !== 'off', '#4aa3ff'], ['M2', motors.TB3 && motors.TB3 !== 'off', '#4aa3ff']);
    const html = items.map(([n, on, c]) => `<span class="${on ? (c ? 'lamp-on' : 'on') : ''}" style="${on && c ? `background:${c}` : ''}">${n}</span>`).join('');
    if (box._h !== html) { box.innerHTML = html; box._h = html; }
  }
}

// ───────────────────────── 입력 처리 ─────────────────────────
const ray = new THREE.Raycaster(); const mouse = new THREE.Vector2();
let down = null, drag = null;
function pick(ev, objs) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  camera.updateMatrixWorld(); scene.updateMatrixWorld();
  ray.setFromCamera(mouse, camera);
  return ray.intersectObjects(objs, true);
}
function planePoint(ev, z) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const pt = new THREE.Vector3();
  return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), pt) ? pt : null;
}
const ownerOf = (o, type) => { while (o) { if (o.userData?.type === type) return o; o = o.parent; } return null; };
function hitTest(ev, deep = false) {
  const st = S.stage;
  const screws = () => [...screwIndex.values()];
  if (st === 'main' || st === 'ctrl' || st === 'check' || st === 'field') {
    if (G.handles.children.length && !S.wireStart) { const hh = pick(ev, G.handles.children)[0]; if (hh) return { ...hh.object.userData }; }
    const h = pick(ev, screws())[0];
    if (h) return { type: 'screw', id: h.object.userData.id };
    if (st === 'check') return null;
    const objs = st === 'field' ? G.fwires.children : G.wires.children;
    if (!deep) { const w = pick(ev, objs)[0]; return w ? { type: 'wire', id: w.object.userData.id } : null; }
    // 클릭 시: 겹치거나 바로 옆에 붙은 전선까지 모두 모은다 (가까운 순)
    const ids = [];
    for (const [dx, dy] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [8, 0], [-8, 0], [0, 8], [0, -8]]) {
      for (const hit of pick({ clientX: ev.clientX + dx, clientY: ev.clientY + dy }, objs)) { const id = hit.object.userData.id; if (!ids.includes(id)) ids.push(id); }
      if (!dx && !dy && !ids.length) break; // 정확히 맞은 전선이 없으면 주변 탐색 생략
    }
    return ids.length ? { type: 'wire', id: ids[0], ids } : null;
  }
  if (st === 'place' || st === 'assemble') {
    const h = pick(ev, G.devices.children.concat(G.panelEls.children))[0];
    if (h) { const d = ownerOf(h.object, 'device'); if (d) return { type: 'panelEl', id: d.userData.socket }; const g = ownerOf(h.object, 'panelEl'); if (g) return { type: 'panelEl', id: g.userData.id }; }
    return null;
  }
  if (st === 'pipe') {
    if (G.handles.children.length) { const hh = pick(ev, G.handles.children)[0]; if (hh) return { ...hh.object.userData }; }
    const hits = pick(ev, G.conduits.children.concat(G.boxes.children, [panelMesh]));
    if (!hits.length) return null;
    // 새들·커넥터는 전선관에 가려지기 쉬우므로 바로 뒤에 있으면 우선 선택
    const h = hits.find((x) => (x.object.userData.type === 'saddle' || x.object.userData.type === 'connector') && x.distance - hits[0].distance < 30) || hits[0];
    const t = h.object.userData.type;
    if (t === 'saddle' || t === 'connector') return { ...h.object.userData };
    if (t === 'conduit') return { type: 'conduit', id: h.object.userData.id, point: h.point };
    if (t === 'panel') return { type: 'box', id: 'CB' };
    const b = ownerOf(h.object, 'box'); if (b) return { type: 'box', id: b.userData.id };
    return null;
  }
  if (st === 'run') {
    const h = pick(ev, G.boxes.children.concat(G.panelEls.children))[0];
    if (!h) return null;
    if (h.object.userData.type === 'fieldDev') return { type: 'fieldDev', id: h.object.userData.id };
    const g = ownerOf(h.object, 'panelEl'); if (g?.userData.id === 'MCCB') return { type: 'mccb' };
  }
  return null;
}

canvas.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  const h = hitTest(ev);
  if (S.stage === 'run' && h?.type === 'fieldDev' && /^PB/.test(h.id) && S.sim) { S.sim.inputs[h.id] = true; S.sim.settle(); S.pressing = h.id; controls.enabled = false; return; }
  if (h?.type === 'connector' && S.stage === 'pipe' && !S.carry && (!S.tool || S.tool === 'connector')) { drag = { type: 'connector', id: h.id, end: h.end, moved: false }; controls.enabled = false; return; }
  if (h?.type === 'saddle' && S.stage === 'pipe' && !S.carry && (!S.tool || S.tool === 'saddle')) { drag = { type: 'saddle', id: h.id, d: h.d, moved: false }; controls.enabled = false; return; }
  if (h?.type === 'chandle' || h?.type === 'cmid') { drag = { type: 'chandle', k: h.k, half: h.half, horiz: h.horiz, moved: false }; controls.enabled = false; return; }
  if (h?.type === 'fhandle') { drag = { type: 'fhandle', i: h.i, moved: false }; controls.enabled = false; return; }
  if (h?.type === 'fmid') { drag = { type: 'fhandle', i: h.k, insert: true, moved: false }; controls.enabled = false; return; }
  if (h?.type === 'handle' || h?.type === 'pmid') { drag = { type: 'handle', k: h.k, half: h.half, horiz: h.horiz, moved: false }; controls.enabled = false; return; }
  if (!S.carry && !S.tool && h && ((S.stage === 'place' && h.type === 'panelEl') || (S.stage === 'pipe' && h.type === 'box' && h.id !== 'CB'))) {
    drag = { ...h, moved: false, undo: false }; controls.enabled = false;
  }
});
canvas.addEventListener('pointermove', (ev) => {
  const coord = $('#coord');
  if (drag?.type === 'connector') { // 커넥터를 다른 접속부(전선관 끝)로 끌어 옮기기
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 4 && !drag.moved) return;
    const pt = planePoint(ev, 11); if (!pt) return;
    let best = null;
    for (const c of S.conduits) {
      if (!c._pts) continue;
      for (const [end, q] of [['from', c._pts[0]], ['to', c._pts[c._pts.length - 1]]]) {
        const dist = Math.hypot(q[0] - pt.x, q[1] - pt.y);
        if (!best || dist < best.dist) best = { c, end, dist };
      }
    }
    if (!best) return;
    const same = best.c.id === drag.id && best.end === drag.end;
    if (!same && !best.c.conn?.[best.end]) { // 비어 있는 접속부로만 이동
      if (!drag.moved) { pushUndo(); drag.moved = true; }
      const old = S.conduits.find((x) => x.id === drag.id);
      old.conn[drag.end] = false;
      best.c.conn = best.c.conn || {}; best.c.conn[best.end] = true;
      drag.id = best.c.id; drag.end = best.end;
      remeshConduit(old); if (best.c !== old) remeshConduit(best.c);
    }
    const cur = S.conduits.find((x) => x.id === drag.id), bid = cur[drag.end];
    const rb = bid === 'CB' ? null : refBox(bid);
    const nm = bid === 'CB' ? '제어함' : rb.kind === 'swbox' ? `박스(${rb.items.join('/')})` : rb.kind === 'octbox' ? '8각 박스' : bid;
    const c2 = $('#coord'); c2.style.display = 'block';
    c2.textContent = `커넥터 위치: ${nm} 접속부${rb && rb.kind === 'tb' ? '  ⚠ 단자대 접속부에는 커넥터 금지' : ''}`;
    return;
  }
  if (drag?.type === 'saddle') { // 새들을 전선관을 따라 끌어 옮기기
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 4 && !drag.moved) return;
    const pt = planePoint(ev, 11); if (!pt) return;
    const c = S.conduits.find((x) => x.id === drag.id); if (!c || !c._pts) return;
    if (!drag.moved) {
      drag.idx = (c.saddles || []).findIndex((x) => Math.abs(x - drag.d) < 0.6);
      if (drag.idx < 0) { drag = null; controls.enabled = true; return; }
      pushUndo(); drag.moved = true;
    }
    const n = nearestOnPoly(c._pts, pt.x, pt.y);
    const v = clamp(Math.round(n.s / 5) * 5, 10, Math.max(10, Math.round(c._len) - 10));
    c.saddles[drag.idx] = v; drag.d = v;
    remeshConduit(c);
    const c2 = $('#coord'); c2.style.display = 'block';
    c2.textContent = `새들 위치: 시작 기구에서 ${v}mm · 끝 기구에서 ${Math.round(c._len - v)}mm  (접속부 300mm 이내 필요)`;
    return;
  }
  if (drag?.type === 'chandle') {
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 4 && !drag.moved) return;
    const pt = planePoint(ev, 11); if (!pt) return;
    if (!drag.moved) { pushUndo(); Object.assign(drag, startConduitDrag(selConduit(), drag.k, drag.half)); drag.moved = true; G.handles.clear(); }
    moveConduitSeg(drag, pt);
    const A = drag.c.path[drag.k];
    const c2 = $('#coord'); c2.style.display = 'block'; c2.textContent = `${drag.horiz ? 'y' : 'x'}=${A[drag.horiz ? 1 : 0]}  (제어함 중심 기준)`;
    return;
  }
  if (drag?.type === 'fhandle') {
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 4 && !drag.moved) return;
    const pt = planePoint(ev, 11); if (!pt) return;
    if (!drag.moved) {
      pushUndo(); drag.w = selFWire();
      if (!drag.w.via) drag.w.via = (fieldAuto.get(drag.w.id) || []).map((q) => q.slice());
      if (drag.insert) drag.w.via.splice(drag.i, 0, [0, 0]); // 새 꺾임 삽입
      drag.moved = true; G.handles.clear();
    }
    drag.w.via[drag.i] = [snap(pt.x, 5), snap(pt.y, 5)];
    remeshFWire(drag.w);
    const c2 = $('#coord'); c2.style.display = 'block'; c2.textContent = `x=${drag.w.via[drag.i][0]}  y=${drag.w.via[drag.i][1]}  (제어함 중심 기준)`;
    return;
  }
  if (drag?.type === 'handle') {
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 4 && !drag.moved) return;
    const pt = planePoint(ev, PZ + 2); if (!pt) return;
    if (!drag.moved) { pushUndo(); Object.assign(drag, startSegDrag(drag.k, drag.half)); drag.moved = true; G.handles.clear(); }
    moveSeg(drag, pt);
    return;
  }
  if (drag) {
    const z = drag.type === 'panelEl' ? PZ : 0; const pt = planePoint(ev, z); if (!pt) return;
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5 && !drag.moved) return;
    if (!drag.undo) { pushUndo(); drag.undo = true; }
    drag.moved = true;
    if (drag.type === 'panelEl') {
      const e = refEl(drag.id), g = socketGeometry(SOCKET_OF(drag.id), e.w, e.h);
      S.placed[drag.id].x = clamp(snap(pt.x, 1), -200 + g.w / 2, 200 - g.w / 2); S.placed[drag.id].y = clamp(snap(pt.y, 1), -210 + g.h / 2, 210 - g.h / 2);
      const obj = G.panelEls.children.find((o) => o.userData.id === drag.id); obj.position.set(S.placed[drag.id].x, S.placed[drag.id].y, PZ);
      const dv = G.devices.children.find((o) => o.userData.socket === drag.id); if (dv) dv.position.copy(obj.position);
      coord.style.display = 'block'; coord.textContent = `${drag.id}  x=${S.placed[drag.id].x}  y=${S.placed[drag.id].y}  (제어판 중심 기준, 도면 x=${Math.round(e.x)} y=${Math.round(e.y)})`;
    } else {
      const prev = S.boxes[drag.id];
      S.boxes[drag.id] = { x: snap(pt.x, 5), y: snap(pt.y, 5) };
      S.boxObj[drag.id].position.set(S.boxes[drag.id].x, S.boxes[drag.id].y, 0);
      followConduits(drag.id, S.boxes[drag.id].x - prev.x, S.boxes[drag.id].y - prev.y);
      { const mt = G.motors.children.find((o) => o.userData.tb === drag.id); if (mt) placeMotor(mt, boxAt(drag.id)); }
      followFieldWires(drag.id, prev, S.boxes[drag.id].x - prev.x, S.boxes[drag.id].y - prev.y);
      const rb = refBox(drag.id);
      coord.style.display = 'block'; coord.textContent = `x=${S.boxes[drag.id].x}  y=${S.boxes[drag.id].y}  (제어함 중심 기준, 도면 x=${Math.round(rb.x)} y=${Math.round(rb.y)})`;
    }
    return;
  }
  if (S.carry && ghost) {
    const z = S.carry.type === 'panelEl' ? PZ : 0; const pt = planePoint(ev, z);
    if (pt) {
      const s = S.carry.type === 'panelEl' ? 1 : 5;
      ghost.visible = true; ghost.position.set(snap(pt.x, s), snap(pt.y, s), z);
      const r = S.carry.type === 'panelEl' ? refEl(S.carry.id) : refBox(S.carry.id);
      coord.style.display = 'block'; coord.textContent = `x=${snap(pt.x, s)}  y=${snap(pt.y, s)}  (${S.carry.type === 'panelEl' ? '제어판' : '제어함'} 중심 기준${S.guide ? `, 도면 x=${Math.round(r.x)} y=${Math.round(r.y)}` : ''})`;
    }
    return;
  }
  coord.style.display = 'none';
  if (ev.buttons) return;
  const h = hitTest(ev);
  canvas.style.cursor = h ? 'pointer' : '';
  if (h?.type === 'screw') { placeRing(hoverRing, h.id); const n = nodeOf(h.id); setHint(`단자 <b>${h.id}</b> — 접속 ${wireCount(h.id)}가닥${S.wireStart ? ` · ${S.wireStart} 에서 연결 중` : ''}`); } else hoverRing.visible = false;
  if (S.wireStart && (S.stage === 'main' || S.stage === 'ctrl' || S.stage === 'field')) updateRubber(ev);
});
addEventListener('pointerup', (ev) => {
  controls.enabled = true;
  if (S.pressing) { if (S.sim) { S.sim.inputs[S.pressing] = false; S.sim.settle(); } S.pressing = null; down = null; return; }
  if (drag) {
    const d = drag; drag = null; $('#coord').style.display = 'none';
    if (d.type === 'connector') {
      if (d.moved) { S.sel = { type: 'connector', id: d.id, end: d.end }; rebuildBoard(); markSel(); refreshUI(); save(); down = null; return; }
    }
    if (d.type === 'saddle') {
      if (d.moved) { S.sel = { type: 'saddle', id: d.id, d: d.d }; rebuildBoard(); markSel(); refreshUI(); save(); down = null; return; }
    }
    if (d.type === 'chandle') {
      if (d.moved) finishConduitEdit(d.c);
      else if (ev.altKey && d.half === undefined) { // Alt+클릭: 이 구간의 꺾임 삭제
        const c = selConduit(); const full = c && conduitPath(c);
        if (full && full.length > 2) {
          pushUndo();
          const drop = [d.k, d.k + 1].filter((i) => i > 0 && i < full.length - 1);
          c.path = full.filter((_, i) => !drop.includes(i));
          finishConduitEdit(c);
        }
      }
      down = null; return;
    }
    if (d.type === 'fhandle') {
      if (d.moved) { markSel(); renderTools(); save(); }
      else if (ev.altKey && !d.insert) { // Alt+클릭: 꺾임 삭제
        const w = selFWire();
        if (w) { pushUndo(); if (!w.via) w.via = (fieldAuto.get(w.id) || []).map((q) => q.slice()); w.via.splice(d.i, 1); remeshFWire(w); markSel(); renderTools(); save(); }
      }
      down = null; return;
    }
    if (d.type === 'handle') {
      if (d.moved) { tidyVia(d.w); remeshWire(d.w); markSel(); renderTools(); save(); }
      else if (ev.altKey && d.half === undefined) { // Alt+클릭: 이 구간(양 끝 꺾임)을 없앤다
        const w = selWire(); const full = w && wirePath(w);
        if (full && full.length > 2) {
          pushUndo();
          const via = full.slice(1, -1).map((q) => q.slice());
          // 구간 d.k 의 양 끝점 = full[k], full[k+1] → via 의 k-1, k 번째 (범위 안의 것만 삭제)
          const drop = [d.k - 1, d.k].filter((i) => i >= 0 && i < via.length);
          w.via = via.filter((_, i) => !drop.includes(i));
          tidyVia(w); remeshWire(w); markSel(); renderTools(); save();
        }
      }
      down = null; return;
    }
    if (d.moved) { if (d.type === 'panelEl') { rebuildPanel(); rebuildWires(); rebuildFieldWires(); } else { rebuildBoard(); rebuildFieldWires(); } rebuildGuides(); refreshUI(); save(); down = null; return; }
  }
  if (!down || ev.target !== canvas) { down = null; return; }
  const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y); down = null;
  if (moved > 5) return;
  onClick(ev);
});
function onClick(ev) {
  if (S.carry) { const pt = planePoint(ev, S.carry.type === 'panelEl' ? PZ : 0); if (pt) placeAt(pt); return; }
  const h = hitTest(ev, true);
  const st = S.stage;
  if (S.wireStart && (S.routeMode === 'manual' || S.redraw) && (st === 'main' || st === 'ctrl') && h?.type !== 'screw') {
    const q = wayPoint(ev); if (q) { S.via.push(q); updateRubber(ev); }
    return;
  }
  if (S.wireStart && S.redraw && st === 'field' && h?.type !== 'screw') {
    const pt = planePoint(ev, 11); if (pt) { S.via.push([snap(pt.x, 5), snap(pt.y, 5)]); updateRubber(ev); }
    return;
  }
  if (!h) { const had = !!S.sel; S.sel = null; if (had) renderTools(); selRing.visible = !!S.wireStart || !!S.tester; markSel(); return; }
  if (h.type === 'screw') return clickScrew(h.id);
  if (h.type === 'handle' || h.type === 'fhandle' || h.type === 'fmid' || h.type === 'pmid' || h.type === 'chandle' || h.type === 'cmid') return;
  if (h.type === 'wire') {
    // 같은 자리를 다시 클릭하면 겹친 전선을 차례로 선택
    const ids = h.ids || [h.id];
    const cur = S.sel?.type === 'wire' ? ids.indexOf(S.sel.id) : -1;
    S.wireCands = ids;
    selectWire(ids[(cur + 1) % ids.length], st, ids.length);
    return;
  }
  if (h.type === 'wire') { S.sel = h; markSel(); renderTools(); setHint(st === 'field' ? '전선 선택됨 — 파란 손잡이(경유점)를 끌어 경로 수정 · <kbd>Del</kbd> 삭제' : '전선 선택됨 — 파란 손잡이를 끌어 경로 수정 · <kbd>Del</kbd> 삭제'); return; }
  if (st === 'place' && h.type === 'panelEl') { S.sel = h; markSel(); setHint(`${h.id} 선택됨 — 드래그 이동 · <kbd>R</kbd> 회전 · <kbd>Del</kbd> 삭제`); return; }
  if (st === 'assemble' && h.type === 'panelEl') return clickSocket(h.id);
  if (st === 'pipe') {
    if (S.tool && MD.CONDUIT[S.tool]) { if (h.type === 'box') clickBoxForConduit(h.id); return; }
    if (S.tool === 'saddle' && h.type === 'conduit') {
      const c = S.conduits.find((c) => c.id === h.id); const n = nearestOnPoly(c._pts, h.point.x, h.point.y);
      pushUndo(); (c.saddles = c.saddles || []).push(Math.round(n.s)); rebuildBoard(); refreshUI(); save(); return;
    }
    if (S.tool === 'connector' && h.type === 'conduit') {
      const c = S.conduits.find((c) => c.id === h.id); const n = nearestOnPoly(c._pts, h.point.x, h.point.y);
      const end = n.s < c._len / 2 ? 'from' : 'to';
      pushUndo(); c.conn = c.conn || {}; c.conn[end] = !c.conn[end]; rebuildBoard(); refreshUI(); save(); return;
    }
    if (h.type === 'box' && h.id === 'CB') return;
    S.sel = h; markSel(); renderTools(); setHint(h.type === 'conduit' ? '전선관 선택됨 — 파란 손잡이로 구간 이동 · 초록 손잡이로 꺾임 추가 · <kbd>Alt</kbd>+클릭 꺾임 삭제 · <kbd>Del</kbd> 삭제' : h.type === 'saddle' ? '새들 선택됨 — 끌어서 전선관을 따라 이동 · <kbd>Del</kbd> 삭제' : h.type === 'connector' ? '커넥터 선택됨 — 끌어서 다른 접속부로 이동 · <kbd>Del</kbd> 삭제' : '기구 선택됨 — <kbd>Del</kbd> 로 삭제');
    return;
  }
  if (st === 'run' && S.sim) {
    if (h.type === 'fieldDev' && h.id === 'SS') { S.sim.inputs.SS = S.sim.inputs.SS === 'A' ? 'M' : 'A'; S.sim.settle(); renderTools(); }
    if (h.type === 'mccb') { S.sim.fault = null; S.sim.power = !S.sim.power; S.sim.settle(); if (S.sim.fault) toast(S.sim.fault, 'bad'); renderTools(); }
  }
}
// 직접 그리기: 직전 점에서 수평 또는 수직으로만 이동하도록 맞춘 경유점
function wayPoint(ev) {
  const pt = planePoint(ev, PZ + 2); if (!pt) return null;
  const a = screwPos(S.wireStart); const e = exitOf(a);
  const last = S.via.length ? S.via[S.via.length - 1] : [e.x, e.y];
  let x = clamp(snap(pt.x, 2.5), -196, 196), y = clamp(snap(pt.y, 2.5), -206, 206);
  if (Math.abs(x - last[0]) >= Math.abs(y - last[1])) y = last[1]; else x = last[0];
  return [x, y];
}
function updateRubber(ev) {
  const a = screwPos(S.wireStart); if (!a) return;
  const z = PZ + 4;
  const pts = [new THREE.Vector3(a.x, a.y, a.z + 2)];
  if ((S.routeMode === 'manual' || S.redraw) && (S.stage === 'main' || S.stage === 'ctrl')) {
    const e = exitOf(a); pts.push(new THREE.Vector3(e.x, e.y, z));
    for (const q of S.via) pts.push(new THREE.Vector3(q[0], q[1], z));
    const q = wayPoint(ev); if (q) pts.push(new THREE.Vector3(q[0], q[1], z));
  } else if (S.redraw && S.stage === 'field') {
    for (const q of S.via) pts.push(new THREE.Vector3(q[0], q[1], 30));
    const pt = planePoint(ev, 11); if (pt) pts.push(new THREE.Vector3(snap(pt.x, 5), snap(pt.y, 5), 30));
  } else { const pt = planePoint(ev, a.z); if (pt) pts.push(pt); }
  rubber.geometry.dispose(); rubber.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  rubber.material.color.setHex(WIRE_COLORS[S.color].hex === 0x1b1b1b ? 0x666666 : WIRE_COLORS[S.color].hex); rubber.visible = true;
}
// 직접 그린 전선의 경로 규칙 검사
function manualRouteIssues() {
  const out = [];
  const hit = (p, q, r, pad) => Math.max(Math.min(p[0], q[0]), r.x - r.w / 2 + pad) < Math.min(Math.max(p[0], q[0]), r.x + r.w / 2 - pad) + 0.01 && Math.max(Math.min(p[1], q[1]), r.y - r.h / 2 + pad) < Math.min(Math.max(p[1], q[1]), r.y + r.h / 2 - pad) + 0.01;
  for (const w of S.pwires) {
    if (!w.via) continue;
    const pts = manualPath2D(w); if (!pts) continue;
    let over = false, between = false;
    for (let i = 1; i < pts.length; i++) {
      for (const r of S.rects || []) if (hit(pts[i - 1], pts[i], r, 2)) over = true;
      if (Math.abs(pts[i][0] - pts[i - 1][0]) < 0.5) for (const g of S.gaps || []) if (hit(pts[i - 1], pts[i], g, 0)) between = true;
    }
    if (between) out.push({ sev: 'fail', msg: `기구와 기구 사이 수직 배선: ${w.a} ↔ ${w.b} (실격 사유)` });
    if (over) out.push({ sev: 'warn', msg: `전선이 기구 위를 지나갑니다: ${w.a} ↔ ${w.b}` });
  }
  return out;
}
function selectWire(id, st = S.stage, n = (S.wireCands || []).length) {
  S.sel = { type: 'wire', id }; markSel(); renderTools();
  const more = n > 1 ? ` · 이 자리에 ${n}가닥 — 다시 클릭하면 다음 전선` : '';
  setHint((st === 'field' ? '전선 선택됨 — 파란 손잡이(경유점)를 끌어 경로 수정 · <kbd>Del</kbd> 삭제' : '전선 선택됨 — 파란 손잡이를 끌어 경로 수정 · <kbd>Del</kbd> 삭제') + more);
}
// 겹친 전선 목록 (도구 패널)
function candList(add) {
  const all = S.stage === 'field' ? S.fwires : S.pwires;
  const c = (S.wireCands || []).map((id) => all.find((w) => w.id === id)).filter(Boolean);
  if (c.length < 2 || S.sel?.type !== 'wire' || !c.some((w) => w.id === S.sel.id)) return;
  add(el('h4', {}, `이 자리의 전선 ${c.length}가닥`));
  for (const w of c) {
    const b = el('button', { className: 'colorbtn' + (w.id === S.sel.id ? ' sel' : ''), innerHTML: `<span class="swatch" style="background:${WIRE_COLORS[w.color].css}"></span>${w.a} ↔ ${w.b}`, onclick: () => selectWire(w.id) });
    add(b);
  }
}
let selBox = null, glowMesh = null;
function markSel() {
  if (glowMesh) { glowMesh.material.emissive?.setHex(0x000000); glowMesh = null; }
  if (selBox) { scene.remove(selBox); selBox = null; }
  buildHandles();
  const s = S.sel; if (!s) return;
  let obj = null;
  if (s.type === 'wire') obj = G.wires.children.concat(G.fwires.children).find((o) => o.userData.id === s.id);
  else if (s.type === 'panelEl') obj = G.panelEls.children.find((o) => o.userData.id === s.id);
  else if (s.type === 'box') obj = S.boxObj[s.id];
  else if (s.type === 'conduit') obj = G.conduits.children.find((o) => o.userData.type === 'conduit' && o.userData.id === s.id);
  else obj = G.conduits.children.find((o) => { let f = false; o.traverse((x) => { if (x.userData.type === s.type && x.userData.id === s.id && (x.userData.d === s.d || x.userData.end === s.end)) f = true; }); return f; });
  if (obj) {
    selBox = new THREE.BoxHelper(obj, 0xf0644a); scene.add(selBox);
    if (s.type === 'wire' && obj.material.emissive) { glowMesh = obj; obj.material = obj.material.clone(); obj.material.emissive.setHex(0x8a2c14); glowMesh = obj; }
  }
}
addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT') return;
  if (ev.key === 'Escape') { if (S.carry) { S.carry = null; scene.remove(ghost); ghost = null; } S.tool = S.stage === 'assemble' ? null : S.tool; cancelWire(); S.tester = null; S.sel = null; markSel(); $('#modal').classList.add('hidden'); }
  if (ev.key === 'Backspace' && S.wireStart && S.via.length) { S.via.pop(); rubber.visible = false; return; }
  if (ev.key === 'Delete' || ev.key === 'Backspace') { if (S.sel) { deleteSel(); markSel(); } }
  if ((ev.key === 'r' || ev.key === 'R') && S.sel?.type === 'panelEl' && S.stage === 'place') { pushUndo(); S.placed[S.sel.id].rot = S.placed[S.sel.id].rot ? 0 : 1; rebuildPanel(); rebuildWires(); markSel(); save(); }
  if (ev.key === 'z' && (ev.ctrlKey || ev.metaKey)) undo();
});

// ───────────────────────── PDF 보기 (사용자 PC의 파일만 사용) ─────────────────────────
let pdfDoc = null, pdfN = 5;
async function openPdf(file) {
  if (!window.pdfjsLib) {
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
  pdfDoc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  pdfN = Math.min(7, pdfDoc.numPages); S.dwgOpen = false;
  restoreWinRect(); $('#dwgZoom').style.display = 'none';
  $('#winTitle').textContent = '공개문제 PDF (내 PC 파일)'; $('#pdfNav').style.display = ''; $('#pdfCanvas').style.display = 'block'; $('#dwgHolder').style.display = 'none';
  $('#pdfWin').classList.remove('hidden'); drawPdf();
}
async function drawPdf() {
  const page = await pdfDoc.getPage(pdfN); const vp = page.getViewport({ scale: 2 });
  const c = $('#pdfCanvas'); c.width = vp.width; c.height = vp.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  $('#pdfPage').textContent = `${pdfN} / ${pdfDoc.numPages}`;
}
$('#pdfPrev').onclick = () => { if (pdfDoc && pdfN > 1) { pdfN--; drawPdf(); } };
$('#pdfNext').onclick = () => { if (pdfDoc && pdfN < pdfDoc.numPages) { pdfN++; drawPdf(); } };
$('#pdfClose').onclick = () => { S.dwgOpen = false; $('#pdfWin').classList.add('hidden'); };
// ── 회로도 창: 크기 조절(오른쪽 아래 모서리) · 확대/축소 · 크기 기억 ──
function setDwgZoom(z) {
  S.dwgZoom = z ? Math.max(0.5, Math.min(5, z)) : 1;
  $('#dwgHolder').style.setProperty('--z', S.dwgZoom);
  $('#zVal').textContent = Math.abs(S.dwgZoom - 1) < 0.01 ? '맞춤' : Math.round(S.dwgZoom * 100) + '%';
}
function saveWinRect() {
  const w = $('#pdfWin');
  try { localStorage.setItem('sew-win', JSON.stringify([w.offsetLeft, w.offsetTop, w.offsetWidth, w.offsetHeight])); } catch (e) { /* ignore */ }
}
function restoreWinRect() {
  const w = $('#pdfWin');
  try {
    const r = JSON.parse(localStorage.getItem('sew-win') || 'null');
    if (r) Object.assign(w.style, { left: Math.max(0, Math.min(innerWidth - 120, r[0])) + 'px', top: Math.max(0, Math.min(innerHeight - 60, r[1])) + 'px', width: Math.min(innerWidth, r[2]) + 'px', height: Math.min(innerHeight, r[3]) + 'px' });
  } catch (e) { /* ignore */ }
}
{
  const w = $('#pdfWin'), grip = $('#winGrip'); let o = null;
  grip.addEventListener('pointerdown', (e) => { o = { x: e.clientX, y: e.clientY, w: w.offsetWidth, h: w.offsetHeight }; try { grip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } e.preventDefault(); });
  grip.addEventListener('pointermove', (e) => {
    if (!o) return;
    w.style.width = Math.max(320, Math.min(innerWidth - w.offsetLeft, o.w + e.clientX - o.x)) + 'px';
    w.style.height = Math.max(220, Math.min(innerHeight - w.offsetTop, o.h + e.clientY - o.y)) + 'px';
  });
  const end = () => { if (o) { o = null; saveWinRect(); } };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  $('#zIn').onclick = () => setDwgZoom((S.dwgZoom || 1) * 1.25);
  $('#zOut').onclick = () => setDwgZoom((S.dwgZoom || 1) / 1.25);
  $('#zFit').onclick = () => setDwgZoom(1);
  // Ctrl+휠: 확대/축소
  w.querySelector('.pbody').addEventListener('wheel', (e) => { if (!e.ctrlKey || !S.dwgOpen) return; e.preventDefault(); setDwgZoom((S.dwgZoom || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
  w.querySelector('.phead').addEventListener('pointerup', saveWinRect);
}
function openDiagram() {
  S.dwgOpen = true; S.dwgKey = null; restoreWinRect(); setDwgZoom(S.dwgZoom || 1); $('#dwgZoom').style.display = '';
  $('#winTitle').textContent = '회로도 (다시 그린 도면)'; $('#pdfNav').style.display = 'none'; $('#pdfCanvas').style.display = 'none'; $('#dwgHolder').style.display = 'block';
  $('#pdfWin').classList.remove('hidden'); drawDiagram();
}
function drawDiagram() {
  const key = S.p.id + '|' + (S.sim && S.sim.power ? S.sim.snapshot() + JSON.stringify(Object.values(S.sim.dev).map((d) => d.on)) : '');
  if (key === S.dwgKey) return;
  S.dwgKey = key; $('#dwgHolder').innerHTML = diagramHtml(S);
}
{ // 창 드래그
  const w = $('#pdfWin'), hd = w.querySelector('.phead'); let o = null;
  hd.onpointerdown = (e) => { if (e.target.tagName === 'BUTTON') return; o = { x: e.clientX - w.offsetLeft, y: e.clientY - w.offsetTop }; hd.setPointerCapture(e.pointerId); };
  hd.onpointermove = (e) => { if (o) { w.style.left = e.clientX - o.x + 'px'; w.style.top = e.clientY - o.y + 'px'; } };
  hd.onpointerup = () => { o = null; };
}

// ───────────────────────── 문제 지도 / 코치 바 ─────────────────────────
const refCache = new Map();
function savedProgress(p) {
  let sv = null;
  try { sv = JSON.parse(localStorage.getItem('sew-p' + p.id) || 'null'); } catch (e) { /* ignore */ }
  if (!sv) return 0;
  if (!refCache.has(p.id)) refCache.set(p.id, buildReference(JSON.parse(JSON.stringify(p))));
  const ref = refCache.get(p.id);
  const need = p.panel.filter((e) => DEVICE_OF(e.id)).length;
  const parts = [
    Object.keys(sv.placed || {}).length / p.panel.length,
    (sv.pwires || []).length / Math.max(1, ref.panel.length),
    ((Object.keys(sv.boxes || {}).length) + (sv.conduits || []).length) / Math.max(1, p.board.boxes.length - 1 + p.board.conduits.length),
    (sv.fwires || []).length / Math.max(1, ref.field.length),
    Object.keys(sv.inserted || {}).length / Math.max(1, need),
  ];
  return Math.round((parts.reduce((a, v) => a + Math.min(1, v), 0) / parts.length) * 100);
}
function problemTags(p) {
  const ids = p.panel.map((e) => e.id);
  const tags = [];
  if (ids.some((id) => /^T\d?$/.test(id))) tags.push('타이머');
  if (ids.includes('FR')) tags.push('플리커');
  if (ids.some((id) => /^X\d?$/.test(id))) tags.push('릴레이');
  if (ids.includes('MC1') && ids.includes('MC2')) tags.push('전동기 2대');
  tags.push('EOCR');
  return tags;
}
let mapFilter = 'all';
function renderMap() {
  const q = ($('#mapSearch').value || '').trim();
  const grid = $('#problemGrid'); grid.innerHTML = '';
  let shown = 0, started = 0, doneCount = 0;
  for (const p of PROBLEMS) {
    const fam = p.panel.some((e) => e.id === 'FLS') ? 'A' : 'B';
    const pct = savedProgress(p);
    if (pct > 0) started++;
    if (pct >= 98) doneCount++;
    if (mapFilter !== 'all' && mapFilter !== fam) continue;
    const tags = problemTags(p);
    if (q && !(p.title.includes(q) || tags.some((t) => t.includes(q)) || String(p.id) === q)) continue;
    shown++;
    const C = 2 * Math.PI * 19;
    const card = el('button', { className: 'problem-card', onclick: () => openProblem(p.id) });
    card.innerHTML = `
      <div class="card-top">
        <div class="num">${p.id}<small>번</small></div>
        <div class="ring"><svg width="46" height="46" viewBox="0 0 46 46">
          <circle class="track" cx="23" cy="23" r="19"></circle>
          <circle class="fill" cx="23" cy="23" r="19" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}"></circle>
        </svg><span>${pct}%</span></div>
      </div>
      <h3>${p.title}</h3>
      <div class="tags">
        <span class="tag ${fam === 'A' ? 'family-a' : 'family-b'}">${fam === 'A' ? '플로트레스' : '리밋스위치'}</span>
        ${tags.map((t) => `<span class="tag">${t}</span>`).join('')}
        ${pct >= 98 ? '<span class="tag done-badge">완료</span>' : ''}
      </div>
      <div class="card-foot"><span>${pct === 0 ? '아직 시작 전' : pct >= 98 ? '완성했어요' : '이어서 작업 중'}</span><span class="go">${pct === 0 ? '시작하기' : '이어하기'} →</span></div>`;
    grid.appendChild(card);
  }
  if (!shown) grid.innerHTML = '<div class="map-empty">조건에 맞는 문제가 없어요. 검색어나 필터를 바꿔 보세요.</div>';
  $('#mapSummary').innerHTML = `전체 <b>18문제</b> · 시작한 문제 <b>${started}개</b> · 완성한 문제 <b>${doneCount}개</b>`;
}
function openProblem(id) {
  $('#mapScreen').classList.add('hidden');
  $('#workScreen').classList.remove('hidden');
  localStorage.setItem('sew-last', id);
  S.stage = 'place';
  resize();
  loadProblem(id);
  setView('panel', true);
}
function backToMap() {
  if (S.sim) stopSim();
  $('#workScreen').classList.add('hidden');
  $('#mapScreen').classList.remove('hidden');
  $('#info').classList.remove('open'); $('#drawerScrim').classList.add('hidden');
  renderMap();
}
document.querySelectorAll('.filter-pills button').forEach((b) => {
  b.onclick = () => {
    mapFilter = b.dataset.filter;
    document.querySelectorAll('.filter-pills button').forEach((x) => x.classList.toggle('active', x === b));
    renderMap();
  };
});
$('#mapSearch').addEventListener('input', renderMap);
$('#btnBack').onclick = backToMap;
document.querySelectorAll('#camPills button').forEach((b) => {
  b.onclick = () => setView(b.dataset.view === 'board2' ? 'board' : b.dataset.view);
});
const setDrawer = (open) => {
  $('#info').classList.toggle('open', open);
  $('#drawerScrim').classList.toggle('hidden', !open);
};
$('#btnDrawer').onclick = () => setDrawer(!$('#info').classList.contains('open'));
$('#btnDrawerClose').onclick = () => setDrawer(false);
$('#drawerScrim').onclick = () => setDrawer(false);
$('#btnUndo').onclick = undo;
$('#btnReset').onclick = () => { if (!confirm(`공개문제 ${S.p.id}번의 작업 내용을 모두 지울까요?`)) return; localStorage.removeItem('sew-p' + S.p.id); S.stage = 'place'; loadProblem(S.p.id); };
$('#btnHelp').onclick = () => showModal(`<div class="report"><h3>사용 방법</h3>
<p>실제 실기 작업 순서 그대로 진행합니다: <b>기구 부착 → 주회로 → 보조회로 → 점검·벨테스트 → 배관 → 입선·결선 → 부품 조립 → 동작 시험</b>. 상단 코치 바가 지금 할 일을 알려주고, 단계 여정에서 언제든 오갈 수 있어요.</p>
<ul><li><b>시점</b>: 왼쪽 드래그 회전 · 오른쪽 드래그 이동 · 휠 확대/축소. 위쪽 알약으로 전체/제어판/작업판/동작 시점을 바꿉니다.</li>
<li><b>배치</b>: 도구 카드에서 선택 → 클릭으로 부착, 드래그로 이동, <kbd>R</kbd> 회전, <kbd>Del</kbd> 삭제</li>
<li><b>배선</b>: 나사 클릭 → 나사 클릭. 경로는 <b>자동 정리</b> 또는 <b>직접 그리기</b>(꺾이는 점을 차례로 클릭) 중 선택합니다. <kbd>Esc</kbd> 취소, <kbd>Ctrl+Z</kbd> 되돌리기</li>
<li><b>경로 수정</b>: 그린 전선을 클릭하면 구간마다 파란 손잡이가 나타납니다. 끌어서 옮기거나 &quot;경로 다시 그리기&quot;로 새로 그립니다. 입선 단계의 전선과 배관의 전선관도 같은 방식으로 수정할 수 있습니다.</li>
<li><b>소켓 먼저, 부품은 나중</b>: 배선은 소켓(베이스)에 하고, 릴레이·타이머·전자접촉기는 부품 조립 단계에서 꽂습니다.</li>
<li><b>코치 힌트</b>: 막히면 &quot;코치 힌트&quot;를 눌러 보세요. 방향 → 한쪽 끝 → 정답 순서로 조금씩 알려줍니다.</li>
<li><b>도면 서랍</b>: 결선표·배치도·회로도·동작/핀을 보고, 내 PC의 공개문제 PDF도 브라우저 안에서만 열어 나란히 볼 수 있습니다 (파일은 업로드되지 않습니다).</li></ul>
<p class="muted">단자대 TB5/TB6의 극 번호 배정은 자유입니다. 채점은 &quot;정답 회로와 동일하게 동작하는가&quot;로 판정합니다. 작업 내용은 문제별로 이 브라우저에 자동 저장됩니다.</p></div>`);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.classList.contains('mclose')) $('#modal').classList.add('hidden'); });

// 동작 시험 전류 펄스: 제어판 전선을 따라 흐르는 빛 점
let pulsePts = null;
function updateCurrentPulse(now) {
  const on = S.stage === 'run' && S.sim?.power && !S.sim.fault;
  if (!on) { if (pulsePts) pulsePts.visible = false; return; }
  const pts = [];
  for (const w of S.pwires) {
    const path = wirePath(w); if (!path || path.length < 2) continue;
    const segs = []; let total = 0;
    for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); segs.push(d); total += d; }
    if (!total) continue;
    for (let k = 0; k < 2; k++) {
      let d = ((now / 900 + k * 0.5 + (w.id % 7) * 0.13) % 1) * total;
      for (let i = 0; i < segs.length; i++) {
        if (d <= segs[i]) { const t = segs[i] ? d / segs[i] : 0; pts.push(path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t, PZ + 8); break; }
        d -= segs[i];
      }
    }
  }
  if (!pulsePts) {
    pulsePts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffb03a, size: 9, transparent: true, opacity: 0.95, depthTest: false }));
    pulsePts.renderOrder = 11; scene.add(pulsePts);
  }
  pulsePts.visible = pts.length > 0;
  pulsePts.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
}

// ───────────────────────── 루프 ─────────────────────────
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.camAnim) {
    const a = S.camAnim, t = Math.min(1, (now - a.t0) / 550), k = t * t * (3 - 2 * t);
    camera.position.lerpVectors(a.p0, a.p1, k); controls.target.lerpVectors(a.q0, a.q1, k);
    if (t >= 1) S.camAnim = null;
  }
  controls.update();
  if (S.sim) {
    if (S.sim.power) { const f = S.sim.fault; S.sim.advance(dt); if (S.sim.fault && !f) { toast(S.sim.fault, 'bad'); renderTools(); } }
    updateSimVisual();
    if (S.dwgOpen) drawDiagram();
    for (const m of G.motors.children) { const st = S.sim.motors[m.userData.tb]; if (st === 'fwd') m.userData.fan.rotation.x += dt * 22; else if (st === 'rev') m.userData.fan.rotation.x -= dt * 22; }
    updateCurrentPulse(now);
  }
  const pulse = 1 + 0.25 * Math.sin(now / 130);
  hintRings.forEach((r) => r.scale.setScalar(1.4 * pulse));
  if (S.pulse) {
    const k = (now - S.pulse.t0) / 2500;
    if (k > 1) { S.pulse = null; G.fx.clear(); } else if (!G.fx.children.length) {
      for (const id of S.pulse.ids) { const p = screwPos(id); if (!p) continue; const r = hintRings[0].clone(); r.position.set(p.x, p.y, p.z + 1.5); r.visible = true; G.fx.add(r); }
    }
    G.fx.children.forEach((r) => r.scale.setScalar(1.4 * pulse));
  }
  if (selBox) selBox.update();
  if (!$('#workScreen').classList.contains('hidden')) renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

initInfo();
renderMap();
requestAnimationFrame(tick);
