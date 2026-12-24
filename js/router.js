// 제어판 내부 배선 경로 탐색 (격자 A*, 수평·수직 노출배선)
// 이미 다른 전선이 지나간 칸의 비용: 크게 두어 나란한 옆 칸으로 비켜 가게 한다 (교차는 허용)
const USED_COST = 30;
export class PanelRouter {
  constructor(W = 400, H = 420, cell = 2.5) {
    this.W = W; this.H = H; this.cell = cell;
    this.nx = Math.round(W / cell) + 1; this.ny = Math.round(H / cell) + 1;
    this.block = new Uint8Array(this.nx * this.ny);
    this.used = new Uint16Array(this.nx * this.ny);
  }
  idx(i, j) { return j * this.nx + i; }
  toCell(x, y) {
    return [Math.max(0, Math.min(this.nx - 1, Math.round((x + this.W / 2) / this.cell))),
      Math.max(0, Math.min(this.ny - 1, Math.round((y + this.H / 2) / this.cell)))];
  }
  toXY(i, j) { return [i * this.cell - this.W / 2, j * this.cell - this.H / 2]; }
  setObstacles(rects) {
    this.block.fill(0);
    for (const r of rects) {
      const [i0, j0] = this.toCell(r.x - r.w / 2 - 1.5, r.y - r.h / 2 - 1.5);
      const [i1, j1] = this.toCell(r.x + r.w / 2 + 1.5, r.y + r.h / 2 + 1.5);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.block[this.idx(i, j)] = 1;
    }
    // 가장자리 여백
    for (let i = 0; i < this.nx; i++) { this.block[this.idx(i, 0)] = 1; this.block[this.idx(i, this.ny - 1)] = 1; }
    for (let j = 0; j < this.ny; j++) { this.block[this.idx(0, j)] = 1; this.block[this.idx(this.nx - 1, j)] = 1; }
  }
  clearUsed() { this.used.fill(0); }
  markPath(cells, v = 1) { for (const c of cells) this.used[c] = Math.max(0, this.used[c] + v); }

  // a,b: {x,y} (이미 장애물 밖 출구점)
  route(a, b) {
    const [si, sj] = this.toCell(a.x, a.y), [ti, tj] = this.toCell(b.x, b.y);
    const nx = this.nx, N = nx * this.ny;
    const start = this.idx(si, sj), goal = this.idx(ti, tj);
    // 상태 = cell*4 + dir
    const g = new Float32Array(N * 4).fill(Infinity);
    const prev = new Int32Array(N * 4).fill(-1);
    const heap = new MinHeap();
    const DX = [1, -1, 0, 0], DY = [0, 0, 1, -1];
    for (let d = 0; d < 4; d++) { g[start * 4 + d] = 0; heap.push(start * 4 + d, 0); }
    const h = (c) => Math.abs((c % nx) - ti) + Math.abs(((c / nx) | 0) - tj);
    let found = -1, iter = 0;
    while (heap.size && iter++ < 400000) {
      const s = heap.pop();
      const c = s >> 2, d = s & 3;
      if (c === goal) { found = s; break; }
      const ci = c % nx, cj = (c / nx) | 0;
      const gs = g[s];
      for (let nd = 0; nd < 4; nd++) {
        if ((d ^ 1) === nd && d < 2 === nd < 2 && d !== nd) continue; // 역방향 금지
        const ni = ci + DX[nd], nj = cj + DY[nd];
        if (ni < 0 || nj < 0 || ni >= nx || nj >= this.ny) continue;
        const nc = this.idx(ni, nj);
        if (this.block[nc] && nc !== goal) continue;
        const cost = 1 + (nd !== d ? 8 : 0) + this.used[nc] * USED_COST;
        const ns = nc * 4 + nd, ng = gs + cost;
        if (ng < g[ns]) { g[ns] = ng; prev[ns] = s; heap.push(ns, ng + h(nc)); }
      }
    }
    if (found < 0) return null;
    const cells = [];
    for (let s = found; s >= 0; s = prev[s]) { cells.push(s >> 2); if (prev[s] < 0) break; }
    cells.reverse();
    // 꺾이는 점만 남김
    const pts = [];
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k];
      if (k === 0 || k === cells.length - 1) { pts.push(this.toXY(c % nx, (c / nx) | 0)); continue; }
      const p = cells[k - 1], n = cells[k + 1];
      const d1 = c - p, d2 = n - c;
      if (d1 !== d2) pts.push(this.toXY(c % nx, (c / nx) | 0));
    }
    return { pts, cells };
  }
}

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= val) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v; const top = k[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) {
        let l = 2 * i + 1, r = l + 1, m = i, mv = lv;
        if (l < n && v[l] < mv) { m = l; mv = v[l]; }
        if (r < n && v[r] < mv) { m = r; mv = v[r]; }
        if (m === i) break;
        k[i] = k[m]; v[i] = v[m]; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}
