// 원본 도면과 같은 배치로 그리기 (전사된 좌표 사용)
import { LAYOUTS } from './layouts.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function elementKey(e) {
  if (e.pins && /^\d/.test(e.pins)) return `${e.name}:${e.pins}`;
  if (e.name === 'SS') return `SS:${e.pins.includes('A') ? 'A' : 'M'}`;
  return e.name;
}
// 단자 좌표: 접점 = 중심 ∓12, 부하 = 중심 ∓14. first 가 'B' 면 위(왼쪽) 단자가 v 쪽 결선
function terminals(e, g) {
  const d = e.load ? 14 : 12;
  const a = g.o === 'h' ? [g.x - d, g.y] : [g.x, g.y - d], b = g.o === 'h' ? [g.x + d, g.y] : [g.x, g.y + d];
  return g.first === 'B' ? [[e.v, a], [e.u, b]] : [[e.u, a], [e.v, b]];
}
const onSeg = (q, a, b, tol = 2.5) => {
  if (q[0] < Math.min(a[0], b[0]) - tol || q[0] > Math.max(a[0], b[0]) + tol || q[1] < Math.min(a[1], b[1]) - tol || q[1] > Math.max(a[1], b[1]) + tol) return false;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 0.01) return Math.hypot(q[0] - a[0], q[1] - a[1]) <= tol;
  return Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / L <= tol;
};

/** 전사 데이터 검증: 요소 누락·결선 끊김 목록 (빈 배열이면 정상) */
export function validateLayout(ctl, lay) {
  const errs = [];
  const term = new Map();
  for (const e of ctl.els) {
    const g = lay.els?.[elementKey(e)];
    if (!g) { errs.push(`요소 누락 ${elementKey(e)}`); continue; }
    for (const [n, pt] of terminals(e, g)) { if (!term.has(n)) term.set(n, []); term.get(n).push(pt); }
  }
  for (const [n, pts] of term) {
    const segs = [];
    for (const pl of lay.wires?.[n] || []) for (let i = 1; i < pl.length; i++) segs.push([pl[i - 1], pl[i]]);
    if (!segs.length) { if (pts.some((q) => Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]) > 3)) errs.push(`net ${n} 배선 없음`); continue; }
    const par = segs.map((_, i) => i);
    const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const [a, b] = segs[i], [c, d] = segs[j];
      if (onSeg(a, c, d) || onSeg(b, c, d) || onSeg(c, a, b) || onSeg(d, a, b)) par[find(i)] = find(j);
    }
    const roots = new Set(segs.map((_, i) => find(i)));
    if (roots.size > 1) errs.push(`net ${n} 배선이 ${roots.size}조각으로 끊김`);
    for (const q of pts) if (!segs.some(([a, b]) => onSeg(q, a, b, 4))) errs.push(`net ${n} 단자 (${q}) 미접속`);
  }
  return errs;
}

function symbolLocal(e, on) {
  // 세로 기준(위 = 첫 단자), 중심 (0,0)
  if (e.load) {
    const fill = on ? (e.shape === 'coil' ? '#ffe08a' : '#ffd0d0') : '#fff';
    let s = e.shape === 'bz' ? `<rect x="-13" y="-14" width="26" height="28" fill="${fill}" stroke="#111" stroke-width="1.6"/>` : `<circle r="14" fill="${fill}" stroke="#111" stroke-width="1.6"/>`;
    if (e.shape === 'lamp') s += `<path d="M-10 -10L10 10M10 -10L-10 10" stroke="#bbb" stroke-width="1"/>`;
    return s;
  }
  let s = `<circle cy="-12" r="2.6" fill="#fff" stroke="#111" stroke-width="1.3"/><circle cy="12" r="2.6" fill="#fff" stroke="#111" stroke-width="1.3"/>`;
  const bx = e.nc ? 2.6 : -8;
  s += `<line x1="${bx}" y1="-13" x2="${bx}" y2="13" stroke="#111" stroke-width="2"/>`;
  if (e.mark === 'timer') s += `<path d="M${bx - 9} 0l5 -5v10z" fill="none" stroke="#111" stroke-width="1.2"/><line x1="${bx - 4}" x2="${bx}" stroke="#111"/>`;
  if (e.mark === 'flick') s += `<path d="M${bx - 9} 0l4 -4l4 4l-4 4z" fill="#111"/>`;
  if (e.mark === 'pb') s += `<path d="M${bx} 0h-9M${bx - 9} -5v10" stroke="#111" stroke-width="1.4" fill="none"/>`;
  if (e.mark === 'eocr') s += `<path d="M${bx - 8} -3l6 6m0 -6l-6 6" stroke="#111" stroke-width="1.2"/>`;
  if (e.mark === 'ls') s += `<path d="M${bx - 9} -4h5v8h-5z" fill="none" stroke="#111" stroke-width="1.1"/><line x1="${bx - 4}" x2="${bx}" stroke="#111"/>`;
  if (e.mark === 'ss') s += `<path d="M${bx} 0h-8M${bx - 8} -5h-3v10h3" stroke="#111" stroke-width="1.2" fill="none"/>`;
  return s;
}

export function layoutFor(p) { return LAYOUTS[p.id] || null; }

export function fixedSvg(ctl, lay, live) {
  const { els, H, N } = ctl;
  const xs = [], ys = [];
  for (const g of Object.values(lay.els)) { xs.push(g.x); ys.push(g.y); }
  for (const w of Object.values(lay.wires)) for (const pl of w) for (const q of pl) { xs.push(q[0]); ys.push(q[1]); }
  const start = lay.wires[H]?.[0]?.[0] || [260, 249];
  const mdx = Math.round(start[0] - 260), mdy = Math.round(start[1] - 249);
  xs.push(48); ys.push(150 + mdy, 556 + mdy);
  const fls = lay.els['FLS:5-6'];
  if (fls) ys.push(fls.y + 84, 676 + mdy);
  const x0 = Math.min(...xs) - 10, y0 = Math.min(...ys) - 8, W = Math.max(...xs) + 64 - x0, Hh = Math.max(...ys) + 34 - y0;
  const K = 1.5;
  let s = `<svg class="dwg sch" viewBox="${x0} ${y0} ${W} ${Hh}" width="${Math.round(W * K)}" height="${Math.round(Hh * K)}" xmlns="http://www.w3.org/2000/svg" font-family="'Malgun Gothic',sans-serif" stroke-linecap="round" stroke-linejoin="round">`;
  s += `<rect x="${x0}" y="${y0}" width="${W}" height="${Hh}" fill="#fff"/>`;
  for (const [n, w] of Object.entries(lay.wires)) {
    const bus = +n === H || +n === N;
    const segs = [];
    for (const pl of w) {
      s += `<polyline fill="none" stroke="#111" stroke-width="${bus ? 1.9 : 1.4}" points="${pl.map((q) => q.join(',')).join(' ')}"/>`;
      for (let i = 1; i < pl.length; i++) segs.push([pl[i - 1], pl[i]]);
    }
    // 분기점: 선 끝이 다른 선의 중간에 닿거나 한 점에 3개 이상 모이는 곳
    const dots = new Map();
    for (const q of w.flatMap((pl) => [pl[0], pl[pl.length - 1]])) {
      const near = (a) => Math.hypot(q[0] - a[0], q[1] - a[1]) <= 2;
      const mid = segs.some(([a, b]) => onSeg(q, a, b, 1.5) && !near(a) && !near(b));
      const cnt = segs.filter(([a, b]) => near(a) || near(b)).length;
      if (mid || cnt >= 3) dots.set(q.map(Math.round).join(','), q);
    }
    for (const q of dots.values()) s += `<circle cx="${q[0]}" cy="${q[1]}" r="2.4" fill="#111"/>`;
  }
  s += mainFixedSvg(mdx, mdy);
  if (fls) {
    s += electrodeSvg(fls.x, fls.y);
    // 도면 하단 NOTE (플로트레스 문제 1~9번)
    const nt = (x, y, t) => `<text x="${x + mdx}" y="${y + mdy}" font-size="9.5" fill="#111">${t}</text>`;
    s += nt(48, 629, '※ NOTE') + nt(58, 648, '- 플로트레스 스위치 FLS에서 TB4로 배선되는 E1, E2, E3는 보조회로 전선을 사용합니다.') + nt(58, 667, '- 플로트레스 스위치 FLS의 보호도체(접지) 결선은 제어판(TB6 또는 FLS 소켓)에서 보호도체 회로 전선으로 실시합니다.');
  }
  for (const e of els) {
    const g = lay.els[elementKey(e)]; if (!g) continue;
    const rot = g.o === 'h' ? -90 : 0;
    s += `<g transform="translate(${g.x} ${g.y}) rotate(${rot})">${symbolLocal(e, live && live[e.name])}</g>`;
    const sub = esc([e.pins, e.type].filter(Boolean).join(' '));
    if (e.load) {
      s += `<text x="${g.x}" y="${g.y + 3.5}" font-size="${e.name.length > 3 ? 7.5 : 9.5}" text-anchor="middle" font-weight="bold">${esc(e.name)}</text>`;
      if (e.pins) s += e.name === 'FLS' && fls ? `<text x="${g.x - 16}" y="${g.y + 15}" font-size="7" text-anchor="end" fill="#1565c0">${e.pins}</text>` : `<text x="${g.x + 16}" y="${g.y + 15}" font-size="7" fill="#1565c0">${e.pins}</text>`;
    } else if (g.o === 'h') {
      s += `<text x="${g.x}" y="${g.y - 15}" font-size="9.5" text-anchor="middle" font-weight="bold">${esc(e.name)}</text><text x="${g.x}" y="${g.y + 19}" font-size="7" text-anchor="middle" fill="#1565c0">${sub}</text>`;
    } else {
      s += `<text x="${g.x + 8}" y="${g.y - 2}" font-size="9.5" font-weight="bold">${esc(e.name)}</text><text x="${g.x + 8}" y="${g.y + 8}" font-size="7" fill="#1565c0">${sub}</text>`;
    }
  }
  return s + '</svg>';
}

// ───────────── 주회로 (원본 도면 좌표, 100dpi 기준) ─────────────
// 18문제 공통 도면. dx,dy 는 문제별 미세 위치 차이(퓨즈 2차측 시작점 기준) 보정값
export function mainFixedSvg(dx = 0, dy = 0) {
  const PX = [97, 124, 151], PE = 178, M2X = [232, 259, 286.5], PE2 = 313.5;
  const L = (pts, w = 1.6, extra = '') => `<polyline fill="none" stroke="#111" stroke-width="${w}" points="${pts.map((q) => q.join(',')).join(' ')}" ${extra}/>`;
  const C = (x, y, r = 2.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#111" stroke-width="1.2"/>`;
  const D = (x, y) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#111"/>`;
  const T = (x, y, t, size = 11, o = '') => `<text x="${x}" y="${y}" font-size="${size}" ${o}>${t}</text>`;
  const B = 'font-weight="bold"', MID = 'text-anchor="middle"';
  // 소켓 핀 번호 (원본에는 없는 표기)
  const P = (x, y, t, anchor = 'end') => `<text x="${x}" y="${y}" font-size="7" fill="#1565c0" text-anchor="${anchor}">${t}</text>`;
  let s = `<g transform="translate(${dx} ${dy})">`;
  // TB1
  s += `<rect x="86" y="168.5" width="103" height="16.5" fill="#fff" stroke="#111" stroke-width="1"/>`;
  ['L1', 'L2', 'L3'].forEach((n, i) => { s += T(PX[i], 164, n, 11, `${B} ${MID}`); });
  s += T(PE, 164, 'PE', 11, `${B} ${MID}`) + T(56, 181, 'TB1', 11, B) + T(197, 181, '3P3W AC 220V', 11, B);
  ['갈', '흑', '회'].forEach((n, i) => { s += T(PX[i] + 5, 197, n, 8.5); });
  s += T(PE + 4, 197, '녹-황', 8.5);
  // 전원 → MCCB → EOCR
  PX.forEach((x) => {
    s += L([[x, 179], [x, 204]]) + C(x, 176.5) + C(x, 206.5) + C(x, 231);
    s += `<path d="M${x} 209Q${x + 11} 219 ${x} 228.5" fill="none" stroke="#111" stroke-width="1.5"/>`;
    s += L([[x, 233.5], [x, 290]]);
  });
  PX.forEach((x, i) => { s += P(x - 4.5, 209, i + 1) + P(x - 4.5, 233.5, i + 4) + P(x - 3, 287.5, i + 1) + P(x - 3, 325, i + 7); });
  s += L([[103, 219], [158, 219]], 0.9, 'stroke-dasharray="2.5 2.5"') + T(53, 223, 'MCCB', 11, B);
  // 퓨즈
  s += D(97, 248.5) + L([[97, 248.5], [232, 248.5]]) + D(151, 269) + L([[151, 269], [232, 269]]);
  for (const y of [248.5, 269]) s += `<rect x="232" y="${y - 5}" width="28" height="10" fill="#fff" stroke="#111" stroke-width="1.3"/>` + L([[232, y + 5], [260, y - 5]], 1);
  [[248.5, 'F1'], [269, 'F2']].forEach(([y, n]) => { s += P(230, y - 6.5, `${n}·1`) + P(262, y - 6.5, '2', 'start'); });
  s += T(246, 237, 'FUSE', 11, `${B} ${MID}`) + T(207, 244, '갈', 8.5, MID) + T(207, 264.5, '회', 8.5, MID);
  // EOCR
  s += `<rect x="84" y="290" width="81" height="26.5" fill="#fff" stroke="#111" stroke-width="1.5"/>` + T(124.5, 308, 'EOCR', 12.5, `${B} ${MID}`);
  // EOCR → MC1, 분기 → MC2
  const BY = [363.5, 350, 337];
  PX.forEach((x, i) => {
    s += L([[x, 316.5], [x, 386]]) + D(x, BY[i]) + L([[x, BY[i]], [M2X[i], BY[i]], [M2X[i], 386]]);
  });
  s += T(207, 359.5, '갈', 8.5, MID) + T(207, 346, '흑', 8.5, MID) + T(207, 333, '회', 8.5, MID) + T(207, 319.5, '녹-황', 8.5, MID);
  // 전자접촉기 주접점
  for (const [xs, name, lx] of [[PX, 'MC1', 53], [M2X, 'MC2', 197]]) {
    xs.forEach((x) => {
      s += C(x, 388.5) + C(x, 408.5) + L([[x, 406], [x + 6.5, 389.5]], 1.5) + L([[x + 3, 387], [x + 7, 390.5]], 1);
      s += P(x - 4.5, 386, xs.indexOf(x) + 1) + P(x - 4.5, 417, xs.indexOf(x) + 7);
    });
    s += L([[xs[0] + 4, 398.5], [xs[2] + 3, 398.5]], 0.9, 'stroke-dasharray="2.5 2.5"') + T(lx, 402.5, name, 11, B);
  }
  // 단자대·전동기
  const tb = [[PX, PE, 86, 'TB2', 56, 'M1', 124, ['U1', 'V1', 'W1']], [M2X, PE2, 221.5, 'TB3', 195, 'M2', 259, ['U2', 'V2', 'W2']]];
  for (const [xs, pe, bx, name, lx, mn, mx, lab] of tb) {
    s += `<rect x="${bx}" y="487.5" width="103.5" height="16.5" fill="#fff" stroke="#111" stroke-width="1"/>`;
    xs.forEach((x, i) => { s += L([[x, 411], [x, 495]]) + C(x, 497.5) + T(x + 13.5, 483, lab[i], 10.5, `${B} ${MID}`); });
    s += T(pe + 11, 483, 'PE', 10.5, `${B} ${MID}`) + T(lx, 501.5, name, 11, B) + C(pe, 497.5);
    s += L([[xs[0], 500], [xs[0], 511], [mx - 16, 518]]) + L([[xs[1], 500], [xs[1], 510]]) + L([[xs[2], 500], [xs[2], 511], [mx + 16, 518]]);
    s += `<circle cx="${mx}" cy="531" r="21" fill="#fff" stroke="#111" stroke-width="1.8"/>` + T(mx, 536, mn, 14, `${B} ${MID}`);
    s += L([[mx + 21, 531], [pe, 531]]) + D(pe, 531) + L([[pe, 500], [pe, 542.5]]);
    s += L([[pe - 12, 542.5], [pe + 12, 542.5]], 1.6) + L([[pe - 7, 547], [pe + 7, 547]], 1.4) + L([[pe - 3, 551.5], [pe + 3, 551.5]], 1.2);
  }
  // 보호도체
  s += C(PE, 176.5) + L([[PE, 179], [PE, 495]]) + D(PE, 323.5) + L([[PE, 323.5], [PE2, 323.5], [PE2, 495]]);
  return s + '</g>';
}

// ───────────── 플로트레스 전극선 E1·E2·E3 → TB4, 접지 (원본 도면 좌표, FLS 코일 중심 기준) ─────────────
function electrodeSvg(cx, cy) {
  const L = (pts, w = 1.1) => `<polyline fill="none" stroke="#111" stroke-width="${w}" points="${pts.map((q) => `${cx + q[0]},${cy + q[1]}`).join(' ')}"/>`;
  const T = (x, y, t, o = '') => `<text x="${cx + x}" y="${cy + y}" font-size="9.5" font-weight="bold" ${o}>${t}</text>`;
  const P = (x, y, t) => `<text x="${cx + x}" y="${cy + y}" font-size="7" fill="#1565c0">${t}</text>`;
  let s = '';
  s += L([[9.8, 10], [26.8, 10], [26.8, 59.7]]);            // E1 (FLS 7번)
  s += L([[14, 0], [40, 0], [40, 59.7]]);                   // E2 (FLS 8번)
  s += L([[9.8, -10], [67.3, -10], [67.3, 3.6]]) + L([[53.7, -10], [53.7, 59.7]]); // E3 (FLS 1번) · 접지
  s += `<circle cx="${cx + 53.7}" cy="${cy - 10}" r="2.4" fill="#111"/>`;
  s += L([[60, 3.6], [74.6, 3.6]], 1.4) + L([[62.5, 6.5], [72.1, 6.5]], 1.2) + L([[65, 9.2], [69.6, 9.2]], 1);
  s += `<rect x="${cx + 18.6}" y="${cy + 54.5}" width="43.4" height="16.2" fill="none" stroke="#111" stroke-width="0.8"/>`;
  for (const x of [26.8, 40, 53.7]) s += `<circle cx="${cx + x}" cy="${cy + 62.5}" r="2.8" fill="#fff" stroke="#111" stroke-width="1.1"/>`;
  s += T(14, 66, 'TB4', 'text-anchor="end"') + T(24.6, 80, 'E1', 'text-anchor="middle"') + T(40.6, 80, 'E2', 'text-anchor="middle"') + T(56.6, 80, 'E3', 'text-anchor="middle"');
  s += P(28.5, 50, '7') + P(41.7, 50, '8') + P(55.4, 50, '1');
  return s;
}
