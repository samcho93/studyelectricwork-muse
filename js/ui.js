// 도면 서랍 · 모달 · 토스트 · 소리
import { WIRE_COLORS, PIN_ROLE, DEVICE_OF, DEVICE_INFO, SOCKET_OF, socketGeometry } from './devices.js';
import { UF, nodeOf, isPanelPin } from './circuit.js';
import { controlSvg, mainSvg, hasFixed } from './schematic.js';

const $ = (q) => document.querySelector(q);
let tab = 'nets';
let lastCtx = null;

export function initInfo() {
  const tabs = $('#infoTabs');
  const defs = [['nets', '결선표'], ['dwg', '배치도'], ['sch', '회로도'], ['op', '동작·핀'], ['pdf', '내 PDF']];
  for (const [id, name] of defs) {
    const b = document.createElement('button'); b.textContent = name; b.dataset.id = id;
    b.onclick = () => { tab = id; if (lastCtx) renderInfo(...lastCtx); };
    tabs.appendChild(b);
  }
}

export function renderInfo(S, api) {
  lastCtx = [S, api];
  document.querySelectorAll('#infoTabs button').forEach((b) => b.classList.toggle('active', b.dataset.id === tab));
  const body = $('#infoBody'); body.innerHTML = '';
  const p = S.p;
  if (tab === 'nets') {
    const uf = new UF();
    for (const w of S.pwires.concat(S.fwires)) uf.union(nodeOf(w.a), nodeOf(w.b));
    const puf = new UF();
    for (const w of S.pwires) puf.union(nodeOf(w.a), nodeOf(w.b));
    body.insertAdjacentHTML('beforeend', `<p class="muted">시퀀스 회로도를 소켓 핀 번호로 옮긴 <b>결선표</b>입니다. 같은 줄의 단자는 모두 서로 연결되어야 합니다. 줄을 누르면 3D에서 위치가 표시됩니다.<br>● 제어판 내 연결 완료 &nbsp; ✔ 외부 기구까지 완료</p>`);
    const ul = document.createElement('ul'); ul.className = 'netlist';
    const order = p.nets.map((n, i) => i).sort((a, b) => rank(S.ref.colors[a]) - rank(S.ref.colors[b]) || a - b);
    for (const i of order) {
      const net = p.nets[i];
      const c = WIRE_COLORS[S.ref.colors[i]];
      const full = new Set(net.map((x) => uf.find(x))).size === 1;
      const pp = net.filter((x) => isPanelPin(p, x));
      const panelOk = pp.length > 1 && new Set(pp.map((x) => puf.find(x))).size === 1;
      const li = document.createElement('li');
      if (full) li.className = 'done';
      li.innerHTML = `<span class="st">${full ? '✔' : panelOk ? '●' : ''}</span><span class="swatch" style="background:${c.css};flex:none;margin-top:3px"></span><span>${net.map((x) => `<span class="pin">${pinLabel(x)}</span>`).join('')}</span>`;
      li.onclick = () => api.highlightNet(i);
      ul.appendChild(li);
    }
    body.appendChild(ul);
    body.insertAdjacentHTML('beforeend', `<p class="muted">※ 제어판 밖 기구(PB·램프·TB1~4 등)는 TB5/TB6 단자대를 거쳐 연결합니다. 단자대 극 번호는 자유롭게 정하세요.</p>`);
  } else if (tab === 'dwg') {
    body.insertAdjacentHTML('beforeend', '<h4>배관 및 기구 배치 (제어함 중심 기준, mm)</h4>' + boardSvg(p));
    body.insertAdjacentHTML('beforeend', '<h4>제어판 내부 기구 배치 (400×420)</h4>' + panelSvg(p));
    body.insertAdjacentHTML('beforeend', `<p class="muted">치수는 공개도면을 바탕으로 한 학습용 값입니다. 실제 시험에서는 지급된 도면의 치수를 따르세요.</p>`);
  } else if (tab === 'op') {
    body.insertAdjacentHTML('beforeend', `<h3>${p.id}번 — ${p.title}</h3><h4>동작 개요</h4><ul>${p.desc.map((d) => `<li>${d}</li>`).join('')}<li>전원 투입 시 EOCR에 전원 공급, PB0(또는 SS 전환)로 정지.</li></ul>`);
    body.insertAdjacentHTML('beforeend', '<h4>기구 핀 구성 (소켓 번호)</h4>');
    const kinds = [...new Set(p.panel.map((e) => DEVICE_OF(e.id)).filter((k) => k && k !== 'FUSE'))];
    for (const k of kinds) {
      const roles = PIN_ROLE[k];
      body.insertAdjacentHTML('beforeend', `<p><b>${DEVICE_INFO[k].name}</b><br>${Object.entries(roles).map(([n, r]) => `<span class="pin">${n}: ${r}</span>`).join('')}</p>`);
    }
    body.insertAdjacentHTML('beforeend', `<div class="tip">8P 소켓: 위 <b>6 5 4 3</b> / 아래 <b>7 8 1 2</b> (홈 아래)<br>12P 소켓: 위 <b>1~6</b> / 아래 <b>7~12</b><br>릴레이 a접점 1-3·8-6, b접점 1-4·8-5, 코일 2-7<br>타이머 순시a 1-3, 한시a 8-6, 한시b 8-5, 전원 2-7<br>MC 주접점 1-7·2-8·3-9, 보조a 4-10, 보조b 5-11, 코일 6-12<br>EOCR 95(10)-96(4) b, 97(11)-98(5) a, 전원 6-12</div>`);
  } else if (tab === 'sch') {
    const b = document.createElement('button'); b.className = 'primary'; b.textContent = '회로도 크게 보기 (별도 창)'; b.style.width = '100%'; b.onclick = () => api.openDiagram();
    body.appendChild(b);
    body.insertAdjacentHTML('beforeend', `<h4>시퀀스 회로도 (주회로 + 제어회로)</h4><div class="schwrap">${controlSvg(p, S.sim && S.sim.power ? liveOf(S) : null)}</div>${hasFixed(p) ? '' : `<h4>주회로</h4><div class="schwrap">${mainSvg(p)}</div>`}<p class="muted">도면 배치로 다시 그린 회로도입니다. 파란 글씨는 소켓 핀 번호와 접점 종류입니다. 동작 시험 중에는 여자된 코일·점등된 램프가 색으로 표시됩니다.</p>`);
  } else if (tab === 'pdf') {
    body.insertAdjacentHTML('beforeend', `<h4>내 PDF 나란히 보기</h4><p class="muted">가지고 계신 공개문제 PDF를 선택하면 이 브라우저 안에서만 열립니다. 파일은 어디로도 전송·저장되지 않습니다. 공개문제 원본 도면·문구는 이 앱에 포함되어 있지 않습니다.</p>`);
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/pdf';
    inp.onchange = () => { if (inp.files[0]) api.openPdf(inp.files[0]).catch((e) => toast('PDF를 열 수 없습니다: ' + e.message, 'bad')); };
    body.appendChild(inp);
  }
}
export function liveOf(S) { const o = { ...S.sim.loads }; for (const [k, v] of Object.entries(S.sim.dev)) o[k] = v.on; return o; }
export function diagramHtml(S) { return `<h4>공개문제 ${S.p.id}번 — 시퀀스 회로도</h4>${controlSvg(S.p, S.sim && S.sim.power ? liveOf(S) : null)}${hasFixed(S.p) ? '' : `<h4>주회로</h4>${mainSvg(S.p)}`}`; }
const rank = (c) => ({ brown: 0, black: 1, gray: 2, gy: 3, yellow: 4 }[c]);
function pinLabel(x) { return x.replace(/([ab])$/, (m, g, o, s) => (/LS\d[ab]$/.test(s) ? '' : g)); }

function boardSvg(p) {
  const xs = [], ys = [];
  for (const b of p.board.boxes) { xs.push(b.x - b.w / 2, b.x + b.w / 2); ys.push(b.y - b.h / 2, b.y + b.h / 2); }
  const x0 = Math.min(...xs) - 90, x1 = Math.max(...xs) + 90, y0 = Math.min(...ys) - 90, y1 = Math.max(...ys) + 60;
  const col = { PE: '#444', CD: '#c0392b', CABLE: '#2c7be5' }, dash = { PE: '', CD: '18 8', CABLE: '4 6' }, num = { PE: '①', CD: '②', CABLE: '③' };
  let s = `<svg class="dwg" viewBox="${x0} ${-y1} ${x1 - x0} ${y1 - y0}" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">`;
  for (const c of p.board.conduits) {
    s += `<polyline fill="none" stroke="${col[c.type]}" stroke-width="9" stroke-dasharray="${dash[c.type]}" points="${c.path.map((q) => `${q[0]},${-q[1]}`).join(' ')}"/>`;
    const a = c.path[0], b = c.path[1]; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    s += `<text x="${mx + 14}" y="${-my + 12}" font-size="38" fill="${col[c.type]}" font-weight="bold">${num[c.type]}</text>`;
  }
  for (const b of p.board.boxes) {
    const name = b.kind === 'controlbox' ? '제어함' : b.kind === 'swbox' ? b.items.join('/') : b.kind === 'octbox' ? 'J' : b.id;
    if (b.kind === 'octbox') s += `<circle cx="${b.x}" cy="${-b.y}" r="50" fill="#fff" stroke="#111" stroke-width="5"/>`;
    else s += `<rect x="${b.x - b.w / 2}" y="${-b.y - b.h / 2}" width="${b.w}" height="${b.h}" fill="${b.kind === 'controlbox' ? '#f6efe0' : '#fff'}" stroke="#111" stroke-width="5"/>`;
    s += `<text x="${b.x}" y="${-b.y + (b.kind === 'controlbox' ? 0 : 12)}" font-size="${b.kind === 'controlbox' ? 46 : 34}" text-anchor="middle" font-weight="bold">${name}</text>`;
    if (b.kind !== 'controlbox') s += `<text x="${b.x}" y="${-b.y + b.h / 2 + 36}" font-size="30" text-anchor="middle" fill="#666">(${Math.round(b.x)}, ${Math.round(b.y)})</text>`;
  }
  s += `<text x="${x0 + 10}" y="${-y0 - 12}" font-size="30" fill="#444">① PE 전선관 ─  ② 플렉시블 ╌  ③ 케이블 ┄</text></svg>`;
  return s;
}
function panelSvg(p) {
  let s = `<svg class="dwg" viewBox="-230 -225 460 450" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif"><rect x="-200" y="-210" width="400" height="420" fill="#f6efe0" stroke="#111" stroke-width="2"/>`;
  for (const e of p.panel) {
    const g = socketGeometry(SOCKET_OF(e.id), e.w, e.h);
    s += `<rect x="${e.x - g.w / 2}" y="${-e.y - g.h / 2}" width="${g.w}" height="${g.h}" fill="#fff" stroke="#111" stroke-width="1.5"/><text x="${e.x}" y="${-e.y + 4}" font-size="11" text-anchor="middle" font-weight="bold">${e.id}</text>`;
  }
  const rows = [...new Set(p.panel.map((e) => Math.round(e.y)))].sort((a, b) => b - a);
  for (const y of rows) s += `<text x="-226" y="${-y + 4}" font-size="9" fill="#c0392b">${y}</text><line x1="-203" x2="-197" y1="${-y}" y2="${-y}" stroke="#c0392b"/>`;
  return s + '</svg>';
}

export function showModal(html) { $('#modalBody').innerHTML = html; $('#modal').classList.remove('hidden'); }
let toastT = 0;
export function toast(msg, cls = '') { const t = $('#toast'); t.textContent = msg; t.className = 'show ' + cls; clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 2600); }
export function setHint(html) { $('#hint').innerHTML = html || ''; }

let actx = null;
const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
export function beep(freq = 1500, dur = 0.2) {
  try { const a = ac(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = freq; o.type = 'square'; g.gain.value = 0.05; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + dur); } catch (e) { /* 소리 불가 */ }
}
export class Buzzer {
  set(on) {
    if (on === !!this.o) return;
    try {
      if (on) { const a = ac(); this.o = a.createOscillator(); this.g = a.createGain(); this.o.type = 'sawtooth'; this.o.frequency.value = 520; this.g.gain.value = 0.035; this.o.connect(this.g).connect(a.destination); this.o.start(); }
      else { this.o.stop(); this.o = null; }
    } catch (e) { this.o = null; }
  }
}
