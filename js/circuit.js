// 회로 해석·시뮬레이션·채점 엔진 (three.js 비의존 — Node 에서도 테스트 가능)
import { ELEMENTS, DEVICE_OF, SOCKET_OF, FIELD_DEV, socketGeometry, BOARD_TB_PINS } from './devices.js';

// ───────────────────────── 핀 / 노드 표기 ─────────────────────────
// 나사 id: "MC1.6", "F1.2", "TB5.3:a", "TB1.L1", "PB1.1"
// 노드 id: 나사 id에서 ":a/:b" 제거 (단자대 한 극의 위/아래 나사는 같은 노드)
export const nodeOf = (screw) => screw.split(':')[0];
export const devOf = (pin) => pin.split('.')[0];

export const familyOf = (p) => (p.panel.some((e) => e.id === 'FLS' || e.id === 'FR') ? 'A' : 'B');

export function isPanelPin(problem, pin) {
  const d = devOf(pin);
  if (d === 'F1' || d === 'F2') return true;
  return problem.panel.some((e) => e.id === d);
}

// ───────────────────────── 공용 Union-Find ─────────────────────────
class UF {
  constructor() { this.p = new Map(); }
  find(a) {
    let p = this.p.get(a);
    if (p === undefined) { this.p.set(a, a); return a; }
    if (p === a) return a;
    const r = this.find(p); this.p.set(a, r); return r;
  }
  union(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p.set(ra, rb); }
}

// ───────────────────────── 회로 모델 ─────────────────────────
export const DEFAULT_SETTINGS = { timer: 3, flicker: 1 };

export class CircuitSim {
  constructor(problem, opts = {}) {
    this.problem = problem;
    this.family = familyOf(problem);
    this.settings = { ...DEFAULT_SETTINGS, ...(opts.settings || {}) };
    this.ls = problem.ls || { LS1: 'a', LS2: 'a' };
    this.wires = [];
    // 조립된 기구: Map(소켓 id → 꽂은 기구 종류). Set/배열이면 정상 기구로 간주
    const ins = opts.inserted || [];
    this.inserted = ins instanceof Map ? new Map(ins) : new Map([...ins].map((id) => [id, DEVICE_OF(id) || 'FUSE']));
    this.fieldPresent = opts.fieldPresent || null; // null = 전부 존재
    this.reset();
  }

  reset() {
    this.time = 0;
    this.power = false;
    this.fault = null;
    this.inputs = { PB0: false, PB1: false, PB2: false, SS: 'M', level: 0, LS1: false, LS2: false };
    this.eocrTrip = false;
    this.dev = {}; // id -> {on, t0, fls}
    this.loads = {};
    this.motors = {};
  }

  setWires(wires) { this.wires = wires.map((w) => [nodeOf(w.a), nodeOf(w.b)]); }

  // 현재 상태의 도통 요소 목록
  _conductors() {
    const out = [];
    const P = this.problem;
    for (const e of P.panel) {
      const kind = e.id === 'F' ? 'FUSE' : this.inserted.get(e.id);
      if (e.id === 'MCCB') {
        if (this.power) for (let i = 1; i <= 3; i++) out.push([`MCCB.${i}`, `MCCB.${i + 3}`]);
        continue;
      }
      if (kind === 'FUSE') {
        if (this.inserted.has('F')) { out.push(['F1.1', 'F1.2']); out.push(['F2.1', 'F2.2']); }
        continue;
      }
      if (!kind || !ELEMENTS[kind]) continue;
      const st = this.dev[e.id] || {};
      const elapsed = this.time - (st.t0 ?? 0);
      for (const el of ELEMENTS[kind]) {
        if (el.t === 'coil') continue;
        let closed = false;
        switch (el.t) {
          case 'thru': closed = true; break;
          case 'a': closed = !!st.on; break;
          case 'b': closed = !st.on; break;
          case 'ta': closed = !!st.on && elapsed >= this.settings.timer - 1e-9; break;
          case 'tb': closed = !(st.on && elapsed >= this.settings.timer - 1e-9); break;
          case 'fa': closed = !!st.on && Math.floor(elapsed / this.settings.flicker + 1e-9) % 2 === 0; break;
          case 'fb': closed = !(st.on && Math.floor(elapsed / this.settings.flicker + 1e-9) % 2 === 0); break;
          case 'eocrB': closed = !(st.on && this.eocrTrip); break;
          case 'eocrA': closed = !!(st.on && this.eocrTrip); break;
          case 'flsA': closed = !!(st.on && st.fls); break;
          case 'flsB': closed = !(st.on && st.fls); break;
        }
        if (closed) out.push([`${e.id}.${el.p[0]}`, `${e.id}.${el.p[1]}`]);
      }
    }
    // 필드 기구
    const has = (d) => !this.fieldPresent || this.fieldPresent.has(d);
    const I = this.inputs;
    for (const d of ['PB0', 'PB1', 'PB2']) {
      if (!has(d)) continue;
      const pressed = I[d];
      const closed = FIELD_DEV[d].contact === 'b' ? !pressed : pressed;
      if (closed) out.push([`${d}.1`, `${d}.2`]);
    }
    if (has('SS')) out.push(I.SS === 'A' ? ['SS.C', 'SS.A'] : ['SS.C', 'SS.M']);
    // 리밋스위치 (TB4 외부)
    if (this.family === 'B') {
      for (const L of ['LS1', 'LS2']) {
        const closed = this.ls[L] === 'b' ? !I[L] : I[L];
        if (closed) out.push([`TB4.${L}a`, `TB4.${L}b`]);
      }
    }
    return out;
  }

  _loadsList() {
    const L = [];
    for (const e of this.problem.panel) {
      const kind = this.inserted.get(e.id);
      if (!kind || !ELEMENTS[kind]) continue;
      const coil = ELEMENTS[kind].find((x) => x.t === 'coil');
      L.push({ id: e.id, a: `${e.id}.${coil.p[0]}`, b: `${e.id}.${coil.p[1]}` });
    }
    for (const d of ['RL', 'GL', 'YL', 'WL', 'BZ']) {
      if (this.fieldPresent && !this.fieldPresent.has(d)) continue;
      if (!this._fieldExists(d)) continue;
      L.push({ id: d, a: `${d}.1`, b: `${d}.2` });
    }
    return L;
  }

  _fieldExists(d) {
    return this.problem.board.boxes.some((b) => (b.items || []).includes(d));
  }

  // 한 번의 정적 해석
  _solve() {
    const uf = new UF();
    for (const [a, b] of this.wires) uf.union(a, b);
    for (const [a, b] of this._conductors()) uf.union(a, b);
    const phase = new Map(); // root -> Set
    let fault = null;
    if (this.power) {
      [['TB1.L1', 'A'], ['TB1.L2', 'B'], ['TB1.L3', 'C']].forEach(([n, ph]) => {
        const r = uf.find(n);
        if (!phase.has(r)) phase.set(r, new Set());
        phase.get(r).add(ph);
      });
      for (const [, s] of phase) if (s.size > 1) fault = `단락(상간 단락): ${[...s].join('-')}상이 직접 연결되었습니다.`;
      const pe = phase.get(uf.find('TB1.PE'));
      if (pe && pe.size) fault = fault || '지락: 보호도체(PE)가 전원선과 연결되었습니다.';
    }
    const ph = (n) => { const s = phase.get(uf.find(n)); return s && s.size === 1 ? [...s][0] : null; };
    const energized = {};
    for (const l of this._loadsList()) {
      const pa = ph(l.a), pb = ph(l.b);
      energized[l.id] = !!(pa && pb && pa !== pb);
    }
    const motors = {};
    for (const tb of ['TB2', 'TB3']) {
      const p = ['U', 'V', 'W'].map((t) => ph(`${tb}.${t}`));
      const uniq = new Set(p.filter(Boolean));
      if (uniq.size === 3) {
        const perm = p.map((x) => 'ABC'.indexOf(x));
        const even = (perm[0] + 1) % 3 === perm[1];
        motors[tb] = even ? 'fwd' : 'rev';
      } else if (uniq.size === 2) motors[tb] = 'single';
      else motors[tb] = 'off';
    }
    return { uf, energized, motors, fault };
  }

  // 전극 감지 (배선만으로 연결되었는지)
  _wireUF() {
    if (this._wuf) return this._wuf;
    const uf = new UF();
    for (const [a, b] of this.wires) uf.union(a, b);
    this._wuf = uf; return uf;
  }

  settle() {
    this._wuf = null;
    for (let it = 0; it < 60; it++) {
      const r = this._solve();
      if (r.fault) {
        this.fault = r.fault; this.power = false;
        for (const k in this.dev) this.dev[k].on = false;
        const r2 = this._solve();
        this.loads = r2.energized; this.motors = r2.motors;
        return false;
      }
      let changed = false;
      for (const e of this.problem.panel) {
        const kind = this.inserted.get(e.id);
        if (!kind || !ELEMENTS[kind]) continue;
        const st = this.dev[e.id] || (this.dev[e.id] = { on: false, t0: 0, fls: false });
        const on = !!r.energized[e.id];
        if (on !== st.on) { st.on = on; st.t0 = this.time; changed = true; }
        if (kind === 'FLS') {
          const w = this._wireUF();
          const touch = (e3, pin, tbPin) => w.find(`${e.id}.${pin}`) === w.find(`TB4.${tbPin}`) && w.find(`${e.id}.1`) === w.find('TB4.E3');
          let fls = st.fls;
          if (!st.on) fls = false;
          else if (this.inputs.level >= 2 && touch(0, 7, 'E1')) fls = true;
          else if (!(this.inputs.level >= 1 && touch(0, 8, 'E2')) && !(this.inputs.level >= 2 && touch(0, 7, 'E1'))) fls = false;
          if (fls !== st.fls) { st.fls = fls; changed = true; }
        }
      }
      this.loads = r.energized; this.motors = r.motors;
      if (!changed) return true;
    }
    this.fault = this.fault || '발진(채터링): 회로가 안정되지 않습니다.';
    return false;
  }

  advance(dt) {
    // 시간 이벤트(타이머/플리커) 경계를 놓치지 않도록 작은 스텝으로 진행
    const step = 0.05;
    let left = dt;
    while (left > 1e-9) {
      const d = Math.min(step, left);
      this.time += d; left -= d;
      this.settle();
    }
  }

  snapshot() {
    const keys = Object.keys(this.loads).sort();
    return keys.map((k) => `${k}:${this.loads[k] ? 1 : 0}`).join(',') + '|' +
      Object.keys(this.motors).sort().map((k) => `${k}:${this.motors[k]}`).join(',') + (this.fault ? '|FAULT' : '');
  }
}

// ───────────────────────── 기준(정답) 배선 생성 ─────────────────────────
// 단자 위치 계산 (제어판 기준 좌표) — 체인 순서 결정용
export function panelPinPos(problem, placement = null) {
  const pos = {};
  for (const e of problem.panel) {
    const pl = placement?.[e.id] || e;
    const kind = SOCKET_OF(e.id);
    const g = socketGeometry(kind, e.w, e.h);
    const rot = pl.rot || 0;
    for (const p of g.pins) {
      const x = pl.x + (rot ? -p.x : p.x), y = pl.y + (rot ? -p.y : p.y);
      let id;
      if (kind === 'FUSE') id = p.n;
      else if (kind === 'TB20') id = `${e.id}.${p.n}`;
      else id = `${e.id}.${p.n}`;
      pos[id] = { x, y, dir: rot ? -p.dir : p.dir };
    }
  }
  return pos;
}

// 필드 기구가 어느 박스에 있는지
export function boxOfField(problem, dev) {
  if (/^TB[1-4]$/.test(dev)) return dev;
  const b = problem.board.boxes.find((x) => (x.items || []).includes(dev));
  return b ? b.id : null;
}

// 박스가 제어함 위/아래 어느 쪽으로 나가는지 (TB5=위, TB6=아래)
export function exitSide(problem, boxId) {
  const cons = problem.board.conduits;
  const seen = new Set([boxId]);
  const q = [boxId];
  while (q.length) {
    const b = q.shift();
    for (const c of cons) {
      const other = c.from === b ? c.to : c.to === b ? c.from : null;
      if (!other || seen.has(other)) continue;
      if (other === 'CB') {
        const end = c.from === 'CB' ? c.path[0] : c.path[c.path.length - 1];
        return end[1] >= 0 ? 'TB5' : 'TB6';
      }
      seen.add(other); q.push(other);
    }
  }
  const bx = problem.board.boxes.find((x) => x.id === boxId);
  return bx && bx.y < 0 ? 'TB6' : 'TB5';
}

function chain(pins, pos) {
  // 최근접 이웃 체인 (단자당 최대 2가닥 보장)
  const left = pins.slice();
  if (left.length < 2) return [];
  left.sort((a, b) => (pos[a]?.x ?? 0) - (pos[b]?.x ?? 0) || (pos[b]?.y ?? 0) - (pos[a]?.y ?? 0));
  const order = [left.shift()];
  while (left.length) {
    const cur = pos[order[order.length - 1]] || { x: 0, y: 0 };
    let bi = 0, bd = Infinity;
    left.forEach((p, i) => {
      const q = pos[p] || { x: 0, y: 0 };
      const d = Math.abs(q.x - cur.x) + Math.abs(q.y - cur.y);
      if (d < bd) { bd = d; bi = i; }
    });
    order.push(left.splice(bi, 1)[0]);
  }
  const w = [];
  for (let i = 0; i + 1 < order.length; i++) w.push([order[i], order[i + 1]]);
  return w;
}

// 주회로 상(phase) 추적 → 전선 색
export function netColors(problem) {
  const nets = problem.nets;
  const mainIdx = new Set(problem.colors?.main || []);
  const pass = {};
  const link = (a, b) => { pass[a] = b; pass[b] = a; };
  for (let i = 1; i <= 3; i++) link(`MCCB.${i}`, `MCCB.${i + 3}`);
  for (const e of problem.panel) {
    if (/^MC\d/.test(e.id) || e.id === 'EOCR') for (let i = 1; i <= 3; i++) link(`${e.id}.${i}`, `${e.id}.${i + 6}`);
  }
  const netOfPin = {};
  nets.forEach((n, i) => n.forEach((p) => { netOfPin[p] = i; }));
  const color = new Array(nets.length).fill('yellow');
  nets.forEach((n, i) => { if (n.some((p) => /\.PE$/.test(p) || p === 'PE')) color[i] = 'gy'; });
  const ph = { 'TB1.L1': 'brown', 'TB1.L2': 'black', 'TB1.L3': 'gray' };
  for (const [start, col] of Object.entries(ph)) {
    const q = [netOfPin[start]];
    const seen = new Set();
    while (q.length) {
      const ni = q.shift();
      if (ni === undefined || seen.has(ni)) continue;
      seen.add(ni);
      if (mainIdx.size === 0 || mainIdx.has(ni) || nets[ni].some((p) => /^F[12]\.1$/.test(p))) color[ni] = col;
      for (const p of nets[ni]) if (pass[p] && netOfPin[pass[p]] !== undefined) q.push(netOfPin[pass[p]]);
    }
  }
  return color;
}

/**
 * 기준 배선 생성.
 * 반환: { panel:[{a,b,color,net}], field:[{a,b,color,net}], tbMap:{ "TB5.3": {net, group} } }
 */
export function buildReference(problem) {
  const pos = panelPinPos(problem);
  const colors = netColors(problem);
  // 박스 위치로 필드 핀 좌표 근사
  const boxPos = {};
  for (const b of problem.board.boxes) boxPos[b.id] = b;
  const pairs = []; // {net, group, side}
  problem.nets.forEach((net, ni) => {
    const groups = {};
    for (const p of net) {
      if (isPanelPin(problem, p)) continue;
      const g = boxOfField(problem, devOf(p));
      (groups[g] = groups[g] || []).push(p);
    }
    for (const g of Object.keys(groups)) pairs.push({ net: ni, group: g, pins: groups[g], side: exitSide(problem, g) });
  });
  // 단자대 극 배정: 그룹 x 순 → 같은 그룹 내 net 순
  const tbMap = {};
  const alloc = { TB5: [], TB6: [] };
  for (const side of ['TB5', 'TB6']) {
    const list = pairs.filter((p) => p.side === side);
    const gx = (g) => {
      // 그룹의 출구(제어함 경계) x 좌표
      const c = problem.board.conduits.find((c) => (c.from === 'CB' || c.to === 'CB'));
      const b = boxPos[g];
      return b ? b.x : 0;
    };
    const tbOrder = (p) => {
      const order = { L1: 0, L2: 1, L3: 2, PE: 3, U: 0, V: 1, W: 2, E1: 0, E2: 1, E3: 2, LS1a: 0, LS1b: 1, LS2a: 2, LS2b: 3 };
      const t = p.pins[0].split('.')[1];
      return order[t] ?? 5;
    };
    list.sort((a, b) => gx(a.group) - gx(b.group) || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0) || tbOrder(a) - tbOrder(b) || a.net - b.net);
    if (list.length > 20) console.warn(`${side} 극 부족: ${list.length}`);
    list.forEach((p, i) => { const pole = `${side}.${i + 1}`; tbMap[pole] = p; alloc[side].push(pole); });
  }
  const inner = (pole) => `${pole}:${pole.startsWith('TB5') ? 'b' : 'a'}`; // 제어판 안쪽 나사
  const outer = (pole) => `${pole}:${pole.startsWith('TB5') ? 'a' : 'b'}`; // 외부 인출 나사
  const panel = [], field = [];
  problem.nets.forEach((net, ni) => {
    const pPins = net.filter((p) => isPanelPin(problem, p));
    const poles = Object.entries(tbMap).filter(([, v]) => v.net === ni).map(([k]) => k);
    const ppos = pos;
    const e3 = net.includes('FLS.1') && net.includes('TB4.E3') && colors[ni] === 'gy';
    if (e3) {
      // E3: 보호도체 모선(녹황)과 FLS 1번을 잇고, FLS 1번 → TB4(E3)는 보조회로 전선(황색)
      const e3Pole = poles.find((pl) => tbMap[pl].group === 'TB4');
      const pe = [...pPins.filter((p) => p !== 'FLS.1'), ...poles.filter((pl) => pl !== e3Pole).map(inner)];
      const ws = chain(pe, ppos);
      const deg = {};
      for (const [a, b] of ws) { deg[a] = (deg[a] || 0) + 1; deg[b] = (deg[b] || 0) + 1; panel.push({ a, b, color: 'gy', net: ni }); }
      const ends = pe.filter((x) => (deg[x] || 0) < 2);
      const f = ppos['FLS.1'];
      ends.sort((x, y) => Math.hypot(ppos[x].x - f.x, ppos[x].y - f.y) - Math.hypot(ppos[y].x - f.x, ppos[y].y - f.y));
      panel.push({ a: ends[0], b: 'FLS.1', color: 'gy', net: ni });
      panel.push({ a: 'FLS.1', b: inner(e3Pole), color: 'yellow', net: ni });
    } else {
      const chainPins = [...pPins, ...poles.map(inner)];
      for (const [a, b] of chain(chainPins, ppos)) panel.push({ a, b, color: colors[ni], net: ni });
    }
    for (const pl of poles) {
      const pr = tbMap[pl];
      if (e3 && pr.group === 'TB4') { field.push({ a: outer(pl), b: 'TB4.E3', color: 'yellow', net: ni }); continue; }
      const fpos = {};
      pr.pins.forEach((p, k) => { const bx = boxPos[devOf(p)] || boxPos[pr.group] || { x: 0, y: 0 }; fpos[p] = { x: bx.x + k, y: bx.y }; });
      // 단자대 → 첫 기구, 이후 기구끼리 점퍼
      const ord = chain(pr.pins, fpos);
      const first = ord.length ? ord[0][0] : pr.pins[0];
      field.push({ a: outer(pl), b: first, color: colors[ni], net: ni });
      for (const [a, b] of ord) field.push({ a, b, color: colors[ni], net: ni });
    }
  });
  return { panel, field, tbMap, colors };
}

// ───────────────────────── 기능 비교 채점 ─────────────────────────
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function scenarioActions(problem) {
  const fam = familyOf(problem);
  const acts = [];
  const devs = new Set(problem.board.boxes.flatMap((b) => b.items || []));
  for (const pb of ['PB0', 'PB1', 'PB2']) if (devs.has(pb)) acts.push({ k: 'press', d: pb });
  if (devs.has('SS')) acts.push({ k: 'ss' });
  if (fam === 'A') acts.push({ k: 'level' });
  if (fam === 'B') { acts.push({ k: 'ls', d: 'LS1' }); acts.push({ k: 'ls', d: 'LS2' }); }
  acts.push({ k: 'trip' }, { k: 'reset' }, { k: 'wait' }, { k: 'wait' });
  return acts;
}

function applyAction(sim, a, r) {
  switch (a.k) {
    case 'press': sim.inputs[a.d] = true; sim.settle(); sim.advance(0.2); sim.inputs[a.d] = false; sim.settle(); break;
    case 'ss': sim.inputs.SS = sim.inputs.SS === 'A' ? 'M' : 'A'; sim.settle(); break;
    case 'level': sim.inputs.level = Math.floor(r() * 3); sim.settle(); break;
    case 'ls': sim.inputs[a.d] = !sim.inputs[a.d]; sim.settle(); break;
    case 'trip': sim.eocrTrip = true; sim.settle(); break;
    case 'reset': sim.eocrTrip = false; sim.settle(); break;
    case 'wait': sim.advance(r() < 0.5 ? 0.7 : sim.settings.timer + 0.6); break;
  }
}

/** 사용자 배선과 기준 배선을 무작위 시나리오로 비교 */
export function compareFunction(problem, userWires, refWires, opts = {}) {
  // 짧은 조작 순서부터 시도해 가장 이해하기 쉬운 반례를 찾는다
  const runs = opts.runs || 120;
  let seed = 1000;
  for (const steps of [2, 4, 7, 14]) {
    const r = compareRun(problem, userWires, refWires, { runs: Math.ceil(runs / 4), steps, inserted: opts.inserted, seed });
    seed += 5000;
    if (!r.ok) return r;
  }
  return { ok: true, mismatches: [] };
}
function compareRun(problem, userWires, refWires, { runs, steps, inserted, seed }) {
  const all = new Set(problem.panel.map((e) => e.id).concat(['F']));
  const ins = inserted || all;
  const acts = scenarioActions(problem);
  const mismatches = [];
  for (let k = 0; k < runs && mismatches.length < 3; k++) {
    const r1 = rng(seed + k), r2 = rng(seed + k);
    const U = new CircuitSim(problem, { inserted: ins }), R = new CircuitSim(problem, { inserted: all });
    U.setWires(userWires); R.setWires(refWires);
    U.power = R.power = true; U.settle(); R.settle();
    const log = ['전원 투입'];
    if (U.snapshot() !== R.snapshot()) { mismatches.push({ log: [...log], user: U.snapshot(), ref: R.snapshot() }); continue; }
    for (let s = 0; s < steps; s++) {
      const a = acts[Math.floor(r1() * acts.length)];
      r2();
      const seed = r1();
      const rr1 = rng(Math.floor(seed * 1e9)), rr2 = rng(Math.floor(seed * 1e9));
      applyAction(U, a, rr1); applyAction(R, a, rr2);
      log.push(describe(a, U));
      if (U.snapshot() !== R.snapshot()) { mismatches.push({ log: [...log], user: U.snapshot(), ref: R.snapshot() }); break; }
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}

function describe(a, sim) {
  switch (a.k) {
    case 'press': return `${a.d} 누름`;
    case 'ss': return `SS → ${sim.inputs.SS === 'A' ? '자동(A)' : '수동(M)'}`;
    case 'level': return `수위 → ${['낮음(E3)', '중간(E2)', '높음(E1)'][sim.inputs.level]}`;
    case 'ls': return `${a.d} ${sim.inputs[a.d] ? '동작' : '복귀'}`;
    case 'trip': return 'EOCR 과부하 트립';
    case 'reset': return 'EOCR 리셋';
    case 'wait': return '시간 경과';
  }
  return '';
}

// ───────────────────────── 구조 점검 ─────────────────────────
export function structuralCheck(problem, wires, ref) {
  const issues = [];
  const cnt = {};
  for (const w of wires) for (const s of [w.a, w.b]) cnt[s] = (cnt[s] || 0) + 1;
  for (const [s, n] of Object.entries(cnt)) if (n > 2) issues.push({ sev: 'fail', msg: `한 단자에 ${n}가닥 접속: ${s} (3가닥 이상 금지)` });
  // 색상 검사: 사용자의 연결 상태에서 각 전선이 속한 회로(net)를 찾아 기준 색과 비교
  const uf = new UF();
  for (const w of wires) uf.union(nodeOf(w.a), nodeOf(w.b));
  const netOfRoot = new Map();
  problem.nets.forEach((n, i) => n.forEach((p) => { const r = uf.find(p); if (!netOfRoot.has(r)) netOfRoot.set(r, i); }));
  for (const w of wires) {
    const ni = netOfRoot.get(uf.find(nodeOf(w.a)));
    if (ni === undefined) continue;
    const want = ref.colors[ni];
    if (w.color === want) continue;
    const ends = [nodeOf(w.a), nodeOf(w.b)];
    if (want === 'gy' && w.color === 'yellow' && ends.some((e) => e === 'FLS.1' || e === 'TB4.E3')) continue; // E3 보조회로 전선 허용
    const nm = { brown: '갈색 2.5㎟', black: '흑색 2.5㎟', gray: '회색 2.5㎟', gy: '녹색-황색 2.5㎟', yellow: '황색 1.5㎟' };
    issues.push({ sev: 'fail', msg: `전선 색상/굵기 불일치: ${w.a} ↔ ${w.b} (${nm[w.color]} → ${nm[want]} 이어야 함)` });
  }
  return issues;
}

// 배선 연결 상태로 기준 net과 비교(어떤 net이 분리/혼합되었는지) — 학습용 힌트
export function netDiff(problem, wires, ref) {
  const uf = new UF();
  for (const w of wires) uf.union(nodeOf(w.a), nodeOf(w.b));
  const hints = [];
  problem.nets.forEach((net, i) => {
    const roots = new Set(net.map((p) => uf.find(p)));
    if (roots.size > 1) hints.push(`미연결: ${net.join(' · ')}`);
  });
  const rootNet = new Map();
  problem.nets.forEach((net, i) => net.forEach((p) => {
    const r = uf.find(p);
    if (rootNet.has(r) && rootNet.get(r) !== i) hints.push(`오접속(서로 다른 회로 연결): ${p}`);
    else rootNet.set(r, i);
  }));
  return hints;
}

export { UF };
