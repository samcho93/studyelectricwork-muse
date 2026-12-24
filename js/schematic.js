// 결선 데이터(넷리스트)에서 시퀀스 회로도를 다시 그린다 (SVG)
import { ELEMENTS, DEVICE_OF, FIELD_DEV } from './devices.js';
import { layoutFor, validateLayout, fixedSvg } from './schematic_fixed.js';

const CONTACT_LABEL = { a: 'a', b: 'b', ta: '한시a', tb: '한시b', fa: '점멸a', fb: '점멸b', eocrB: '95-96', eocrA: '97-98', flsA: 'a', flsB: 'b' };
const IS_B = { b: 1, tb: 1, fb: 1, eocrB: 1, flsB: 1 };

/** 제어회로 요소(접점·부하) 추출 */
export function extractControl(p) {
  const netOf = {};
  p.nets.forEach((n, i) => n.forEach((x) => { netOf[x] = i; }));
  if (netOf['EOCR.11'] === undefined && netOf['EOCR.10'] !== undefined) netOf['EOCR.11'] = netOf['EOCR.10'];
  if (netOf['EOCR.10'] === undefined && netOf['EOCR.11'] !== undefined) netOf['EOCR.10'] = netOf['EOCR.11'];
  const H = netOf['F1.2'], N = netOf['F2.2'];
  const els = [];
  for (const e of p.panel) {
    const kind = DEVICE_OF(e.id);
    if (!kind || !ELEMENTS[kind]) continue;
    for (const el of ELEMENTS[kind]) {
      if (el.main || el.t === 'thru') continue;
      const u = netOf[`${e.id}.${el.p[0]}`], v = netOf[`${e.id}.${el.p[1]}`];
      if (u === undefined || v === undefined) continue;
      if (el.t === 'coil') els.push({ load: true, name: e.id, pins: `${el.p[0]}-${el.p[1]}`, u, v, shape: 'coil' });
      else els.push({ name: e.id, pins: `${el.p[0]}-${el.p[1]}`, type: CONTACT_LABEL[el.t], nc: !!IS_B[el.t], mark: el.t[0] === 't' ? 'timer' : el.t[0] === 'f' && el.t.length === 2 ? 'flick' : el.t.startsWith('eocr') ? 'eocr' : '', u, v });
    }
  }
  const has = (d) => p.board.boxes.some((b) => (b.items || []).includes(d));
  for (const d of ['PB0', 'PB1', 'PB2']) if (has(d) && netOf[`${d}.1`] !== undefined) els.push({ name: d, pins: '', type: FIELD_DEV[d].contact, nc: FIELD_DEV[d].contact === 'b', mark: 'pb', u: netOf[`${d}.1`], v: netOf[`${d}.2`] });
  if (has('SS')) {
    if (netOf['SS.A'] !== undefined) els.push({ name: 'SS', pins: '자동(A)', type: '', nc: false, mark: 'ss', u: netOf['SS.C'], v: netOf['SS.A'] });
    if (netOf['SS.M'] !== undefined) els.push({ name: 'SS', pins: '수동(M)', type: '', nc: true, mark: 'ss', u: netOf['SS.C'], v: netOf['SS.M'] });
  }
  for (const L of ['LS1', 'LS2']) if (netOf[`TB4.${L}a`] !== undefined) els.push({ name: L, pins: 'TB4', type: p.ls?.[L] || 'a', nc: p.ls?.[L] === 'b', mark: 'ls', u: netOf[`TB4.${L}a`], v: netOf[`TB4.${L}b`] });
  for (const d of ['RL', 'GL', 'YL', 'WL', 'BZ']) if (has(d) && netOf[`${d}.1`] !== undefined) els.push({ load: true, name: d, pins: '', u: netOf[`${d}.1`], v: netOf[`${d}.2`], shape: d === 'BZ' ? 'bz' : 'lamp' });
  // 부하는 위쪽(u) = 전원측, 아래(v) = 공통(N)측이 되도록 정리
  for (const e of els) if (e.load && e.u === N && e.v !== N) { const t = e.u; e.u = e.v; e.v = t; }
  return { els, H, N };
}

function layout(p) {
  const { els, H, N } = extractControl(p);
  // BFS 거리
  const adj = new Map();
  const link = (a, b, e) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push({ o: b, e }); };
  for (const e of els) { if (e.v !== N && e.u !== N) { link(e.u, e.v, e); link(e.v, e.u, e); } }
  const dist = new Map([[H, 0]]); const q = [H];
  while (q.length) { const n = q.shift(); for (const { o } of adj.get(n) || []) if (!dist.has(o)) { dist.set(o, dist.get(n) + 1); q.push(o); } }
  const used = els.filter((e) => dist.has(e.u) || dist.has(e.v));
  for (const e of used) for (const n of [e.u, e.v]) if (n !== N && !dist.has(n)) dist.set(n, 1);
  const order = [...dist.keys()].sort((a, b) => dist.get(a) - dist.get(b) || a - b);
  const rank = new Map(order.map((n, i) => [n, i]));
  const level = new Map(order.map((n) => [n, 0]));
  for (const e of used) { if (e.u === N || e.v === N) continue; if (rank.get(e.u) > rank.get(e.v)) { const t = e.u; e.u = e.v; e.v = t; } }
  for (const n of order) for (const e of used) if (e.u === n && e.v !== N) level.set(e.v, Math.max(level.get(e.v), level.get(n) + 1));
  const maxL = Math.max(...level.values());
  level.set(N, maxL + 1);
  // 열 배치 (깊이 우선)
  let col = 0; const seen = new Set();
  const visit = (n) => {
    if (seen.has(n)) return; seen.add(n);
    const below = used.filter((e) => e.u === n).sort((a, b) => (a.load ? 1 : 0) - (b.load ? 1 : 0) || level.get(a.v) - level.get(b.v));
    for (const e of below) { if (e.col !== undefined) continue; e.col = col++; if (e.v !== N) visit(e.v); }
  };
  visit(H);
  for (const n of order) visit(n);
  return { els: used, level, H, N, cols: col, maxL };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** 원본 배치 데이터가 있어 주회로까지 한 장으로 그려지는 문제인지 */
export function hasFixed(p) { const lay = layoutFor(p); return !!lay && !validateLayout(extractControl(p), lay).length; }
export function controlSvg(p, live = null) {
  const lay = layoutFor(p);
  if (lay) { const ctl = extractControl(p); if (!validateLayout(ctl, lay).length) return fixedSvg(ctl, lay, live); }
  return autoSvg(p, live);
}

function autoSvg(p, live = null) {
  const L = layout(p);
  const CW = 66, RH = 84, X0 = 70, Y0 = 46;
  const x = (c) => X0 + c * CW, y = (l) => Y0 + l * RH;
  const yN = y(L.maxL + 1) + 26;
  const W = X0 + L.cols * CW + 30, Hh = yN + 40;
  // 같은 높이에서 서로 다른 결선이 겹치지 않도록 단(track)을 나눈다
  const span = new Map();
  for (const e of L.els) for (const n of [e.u, e.v]) { const xx = x(e.col); const c = span.get(n) || [xx, xx]; span.set(n, [Math.min(c[0], xx), Math.max(c[1], xx)]); }
  const track = new Map(); const byLevel = new Map();
  for (const [n, sp] of [...span].sort((a, b) => a[1][0] - b[1][0])) {
    if (n === L.H || n === L.N) continue;
    const lv = L.level.get(n); const rows = byLevel.get(lv) || []; byLevel.set(lv, rows);
    let t = rows.findIndex((end) => end < sp[0] - 4);
    if (t < 0) { t = rows.length; rows.push(0); }
    rows[t] = sp[1]; track.set(n, t);
  }
  const yOf = (n) => (n === L.N ? yN : y(L.level.get(n)) + (track.get(n) || 0) * 11);
  let s = `<svg class="dwg sch" viewBox="0 0 ${W} ${Hh}" width="${W}" xmlns="http://www.w3.org/2000/svg" font-family="'Malgun Gothic',sans-serif" stroke-linecap="round">`;
  s += `<rect width="${W}" height="${Hh}" fill="#fff"/>`;
  // 모선·중간 결선(수평선)
  const att = new Map();
  for (const e of L.els) for (const n of [e.u, e.v]) { if (!att.has(n)) att.set(n, []); att.get(n).push(x(e.col)); }
  for (const [n, xs] of att) {
    const bus = n === L.H || n === L.N;
    const x0 = bus ? 24 : Math.min(...xs), x1 = bus ? W - 16 : Math.max(...xs);
    s += `<line x1="${x0}" y1="${yOf(n)}" x2="${x1}" y2="${yOf(n)}" stroke="#111" stroke-width="${bus ? 2.6 : 1.6}"/>`;
    if (xs.length >= 3 || bus) for (const xx of xs) s += `<circle cx="${xx}" cy="${yOf(n)}" r="2.6" fill="#111"/>`;
  }
  s += `<text x="26" y="${yOf(L.H) - 9}" font-size="12" font-weight="bold" fill="#7a4a24">퓨즈 F1 2차 (L1측)</text>`;
  s += `<text x="26" y="${yN + 18}" font-size="12" font-weight="bold" fill="#666">퓨즈 F2 2차 (L3측) 공통선</text>`;
  for (const e of L.els) {
    const cx = x(e.col), y0 = yOf(e.u), y1 = yOf(e.v);
    const on = live && live[e.name];
    if (e.load) {
      const cy = yN - 40;
      s += `<line x1="${cx}" y1="${y0}" x2="${cx}" y2="${cy - 17}" stroke="#111" stroke-width="1.6"/><line x1="${cx}" y1="${cy + 17}" x2="${cx}" y2="${y1}" stroke="#111" stroke-width="1.6"/>`;
      const fill = on ? (e.shape === 'coil' ? '#ffe08a' : '#ffd0d0') : '#fff';
      if (e.shape === 'bz') s += `<rect x="${cx - 16}" y="${cy - 15}" width="32" height="30" fill="${fill}" stroke="#111" stroke-width="1.8"/>`;
      else s += `<circle cx="${cx}" cy="${cy}" r="17" fill="${fill}" stroke="#111" stroke-width="1.8"/>`;
      if (e.shape === 'lamp') s += `<path d="M${cx - 12} ${cy - 12}L${cx + 12} ${cy + 12}M${cx + 12} ${cy - 12}L${cx - 12} ${cy + 12}" stroke="#bbb" stroke-width="1"/>`;
      s += `<text x="${cx}" y="${cy + 4}" font-size="${e.name.length > 3 ? 9.5 : 11.5}" text-anchor="middle" font-weight="bold">${esc(e.name)}</text>`;
      if (e.pins) s += `<text x="${cx + 20}" y="${cy + 4}" font-size="9" fill="#1565c0">${e.pins}</text>`;
      continue;
    }
    const cy = y0 + RH / 2;
    s += `<line x1="${cx}" y1="${y0}" x2="${cx}" y2="${cy - 11}" stroke="#111" stroke-width="1.6"/><line x1="${cx}" y1="${cy + 11}" x2="${cx}" y2="${y1}" stroke="#111" stroke-width="1.6"/>`;
    s += `<circle cx="${cx}" cy="${cy - 11}" r="2.6" fill="#fff" stroke="#111" stroke-width="1.4"/><circle cx="${cx}" cy="${cy + 11}" r="2.6" fill="#fff" stroke="#111" stroke-width="1.4"/>`;
    // a접점: 단자에서 떨어진 가동편 / b접점: 단자에 닿은 가동편
    const bx = e.nc ? cx + 2.6 : cx - 8;
    s += `<line x1="${bx}" y1="${cy - 12}" x2="${bx}" y2="${cy + 12}" stroke="#111" stroke-width="2"/>`;
    if (e.mark === 'timer') s += `<path d="M${bx - 9} ${cy}l5 -5v10z" fill="none" stroke="#111" stroke-width="1.3"/><line x1="${bx - 4}" y1="${cy}" x2="${bx}" y2="${cy}" stroke="#111"/>`;
    if (e.mark === 'flick') s += `<path d="M${bx - 9} ${cy}l4 -4l4 4l-4 4z" fill="#111"/>`;
    if (e.mark === 'pb') s += `<path d="M${bx} ${cy}h-9M${bx - 9} ${cy - 5}v10" stroke="#111" stroke-width="1.5" fill="none"/>`;
    if (e.mark === 'eocr') s += `<path d="M${bx - 8} ${cy - 3}l6 6m0 -6l-6 6" stroke="#111" stroke-width="1.3"/>`;
    if (e.mark === 'ls') s += `<path d="M${bx - 9} ${cy - 4}h5v8h-5z" fill="none" stroke="#111" stroke-width="1.2"/><line x1="${bx - 4}" y1="${cy}" x2="${bx}" y2="${cy}" stroke="#111"/>`;
    if (e.mark === 'ss') s += `<path d="M${bx} ${cy}h-8M${bx - 8} ${cy - 5}h-3v10h3" stroke="#111" stroke-width="1.3" fill="none"/>`;
    s += `<text x="${cx + 9}" y="${cy - 3}" font-size="11.5" font-weight="bold">${esc(e.name)}</text>`;
    s += `<text x="${cx + 9}" y="${cy + 10}" font-size="9" fill="#1565c0">${esc([e.pins, e.type].filter(Boolean).join(' '))}</text>`;
  }
  return s + '</svg>';
}

/** 주회로 (18문제 공통 구조) */
export function mainSvg(p) {
  const fam = p.panel.some((e) => e.id === 'FLS');
  const C = ['#7a4a24', '#1b1b1b', '#8d8d8d'];
  let s = `<svg class="dwg sch" viewBox="0 0 520 474" width="520" xmlns="http://www.w3.org/2000/svg" font-family="'Malgun Gothic',sans-serif" stroke-linecap="round"><rect width="520" height="474" fill="#fff"/>`;
  const px = [60, 95, 130], pe = 175;
  const T = (x, y, t, o = '') => `<text x="${x}" y="${y}" font-size="11" ${o}>${t}</text>`;
  s += T(18, 24, 'TB1', 'font-weight="bold"') + T(215, 24, '3상 3선 AC 220V', 'font-weight="bold"');
  ['L1', 'L2', 'L3'].forEach((n, i) => { s += T(px[i] - 7, 24, n) + `<circle cx="${px[i]}" cy="34" r="3" fill="#fff" stroke="#111"/>`; });
  s += T(pe - 7, 24, 'PE') + `<circle cx="${pe}" cy="34" r="3" fill="#fff" stroke="#111"/>`;
  px.forEach((x, i) => {
    s += `<line x1="${x}" y1="37" x2="${x}" y2="62" stroke="${C[i]}" stroke-width="2.4"/>`;
    s += `<path d="M${x} 62q9 9 0 18" fill="none" stroke="#111" stroke-width="1.6"/><line x1="${x}" y1="80" x2="${x}" y2="150" stroke="${C[i]}" stroke-width="2.4"/>`;
    s += T(x + 5, 58, i + 1, 'fill="#1565c0" font-size="9"') + T(x + 5, 92, i + 4, 'fill="#1565c0" font-size="9"');
  });
  s += T(14, 75, 'MCCB', 'font-weight="bold"') + `<line x1="60" y1="71" x2="130" y2="71" stroke="#111" stroke-dasharray="3 3"/>`;
  // 퓨즈 분기
  [[0, 108, 'F1', '갈'], [2, 128, 'F2', '회']].forEach(([i, yy, n]) => {
    s += `<circle cx="${px[i]}" cy="${yy}" r="2.8" fill="#111"/><line x1="${px[i]}" y1="${yy}" x2="250" y2="${yy}" stroke="${C[i]}" stroke-width="2.4"/>`;
    s += `<rect x="250" y="${yy - 6}" width="34" height="12" fill="#fff" stroke="#111" stroke-width="1.5"/><line x1="250" y1="${yy + 6}" x2="284" y2="${yy - 6}" stroke="#111"/>`;
    s += `<line x1="284" y1="${yy}" x2="330" y2="${yy}" stroke="#d4b106" stroke-width="2"/>` + T(228, yy - 4, n, 'font-weight="bold"') + T(334, yy + 4, i === 0 ? '→ 제어회로 전원측 (황색 1.5㎟)' : '→ 제어회로 공통측 (황색 1.5㎟)', 'font-size="10"');
  });
  s += `<rect x="42" y="150" width="106" height="30" fill="#fff" stroke="#111" stroke-width="1.8"/>` + T(78, 170, 'EOCR', 'font-weight="bold"');
  px.forEach((x, i) => { s += T(x + 4, 147, i + 1, 'fill="#1565c0" font-size="9"') + T(x + 4, 192, i + 7, 'fill="#1565c0" font-size="9"') + `<line x1="${x}" y1="180" x2="${x}" y2="${216 + i * 12}" stroke="${C[i]}" stroke-width="2.4"/>`; });
  // 분기: MC1 (왼쪽) / MC2 (오른쪽)
  const mcx = [[60, 95, 130], [270, 305, 340]];
  mcx.forEach((xs, m) => {
    xs.forEach((x, i) => {
      const yb = 216 + i * 12;
      if (m === 1) s += `<line x1="${px[i]}" y1="${yb}" x2="${x}" y2="${yb}" stroke="${C[i]}" stroke-width="2.4"/><circle cx="${px[i]}" cy="${yb}" r="2.8" fill="#111"/>`;
      s += `<line x1="${x}" y1="${yb}" x2="${x}" y2="268" stroke="${C[i]}" stroke-width="2.4"/><circle cx="${x}" cy="268" r="2.6" fill="#fff" stroke="#111"/><circle cx="${x}" cy="292" r="2.6" fill="#fff" stroke="#111"/>`;
      s += `<line x1="${x - 8}" y1="266" x2="${x - 8}" y2="294" stroke="#111" stroke-width="2"/><line x1="${x}" y1="295" x2="${x}" y2="372" stroke="${C[i]}" stroke-width="2.4"/>`;
      s += T(x + 5, 264, i + 1, 'fill="#1565c0" font-size="9"') + T(x + 5, 306, i + 7, 'fill="#1565c0" font-size="9"');
      s += `<circle cx="${x}" cy="375" r="3" fill="#fff" stroke="#111"/>` + T(x - 5, 393, 'UVW'[i]);
    });
    s += `<line x1="${xs[0] - 8}" y1="280" x2="${xs[2] - 8}" y2="280" stroke="#111" stroke-dasharray="3 3"/>` + T(xs[2] + 16, 284, `MC${m + 1}`, 'font-weight="bold"');
    s += T(xs[0] - 42, 379, `TB${m + 2}`, 'font-weight="bold"') + `<circle cx="${xs[1]}" cy="430" r="22" fill="#fff" stroke="#111" stroke-width="1.8"/>` + T(xs[1] - 9, 435, `M${m + 1}`, 'font-weight="bold" font-size="13"');
    xs.forEach((x) => { s += `<line x1="${x}" y1="396" x2="${xs[1] + (x - xs[1]) * 0.45}" y2="${411}" stroke="#111"/>`; });
    const gx = xs[2] + 45;
    s += `<circle cx="${gx}" cy="375" r="3" fill="#fff" stroke="#111"/>` + T(gx - 7, 393, 'PE');
    s += `<path d="M${pe} 37V200H${m === 0 ? pe : gx}V372" fill="none" stroke="#3fae3f" stroke-width="2.4" stroke-dasharray="7 4"/>`;
  });
  s += `<circle cx="${pe}" cy="200" r="2.8" fill="#3fae3f"/>`;
  s += T(196, 196, '보호도체 녹색-황색 2.5㎟ (단자대 TB5/TB6 경유)', 'font-size="10" fill="#2f7d32"');
  if (fam) s += T(14, 464, '플로트레스: FLS 7→E1, 8→E2, 1→E3(접지 공통) — TB4', 'font-size="10" fill="#444"');
  else s += T(14, 464, '리밋스위치 LS1·LS2는 TB4 단자대에 접속', 'font-size="10" fill="#444"');
  return s + '</svg>';
}
