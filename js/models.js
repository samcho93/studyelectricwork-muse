// three.js 절차적 모델 (소켓·단자대·차단기·박스·전선관 등)
import * as THREE from 'three';
import { socketGeometry, SOCKET_OF, DEVICE_OF, DEVICE_INFO, FIELD_DEV, BOARD_TB_PINS, BOX_SIZE } from './devices.js';

export const PZ = 12; // 제어판 표면 높이(작업판 기준)
const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, ...o });
const MAT = {
  black: M(0x1c1c1e, { roughness: 0.45 }),
  dark: M(0x2c2d30),
  metal: M(0xc9ccd1, { metalness: 0.85, roughness: 0.3 }),
  brass: M(0xc9a54a, { metalness: 0.8, roughness: 0.35 }),
  white: M(0xf2f2ee),
  gray: M(0x9a9da2),
  boxGray: M(0xb9bcc0, { roughness: 0.5 }),
};

export function makeWoodTexture(w = 512, h = 512, base = '#d9b98a') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * h;
    g.strokeStyle = `rgba(${120 + Math.random() * 40},${80 + Math.random() * 30},${40},${0.05 + Math.random() * 0.1})`;
    g.lineWidth = 0.5 + Math.random() * 1.6;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 3 + (Math.random() - 0.5) * 2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function labelPlane(text, w, h, { bg = '#ffffff', fg = '#111', font = 'bold 64px sans-serif', pad = 0.12 } = {}) {
  const c = document.createElement('canvas');
  const s = 256 / Math.max(w, h);
  c.width = Math.max(32, Math.round(w * s * 2)); c.height = Math.max(32, Math.round(h * s * 2));
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = c.height * (1 - pad * 2);
  g.font = `bold ${size}px "Malgun Gothic", sans-serif`;
  const tw = g.measureText(text).width;
  if (tw > c.width * (1 - pad)) { size *= (c.width * (1 - pad)) / tw; g.font = `bold ${size}px "Malgun Gothic", sans-serif`; }
  g.fillText(text, c.width / 2, c.height / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: !bg }));
  return m;
}

function screwMesh(r = 2.6) {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1.6, 14), MAT.metal);
  head.rotation.x = Math.PI / 2;
  g.add(head);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(r * 1.6, 0.5, 0.4), MAT.dark);
  slot.position.z = 0.75; g.add(slot);
  const slot2 = slot.clone(); slot2.rotation.z = Math.PI / 2; g.add(slot2);
  return g;
}

// 클릭용 투명 히트박스 포함 나사
function addScrew(group, id, x, y, z, dir, r = 2.6) {
  const s = screwMesh(r);
  s.position.set(x, y, z);
  group.add(s);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(r + 1.6, r + 1.6, 4, 10), new THREE.MeshBasicMaterial({ visible: false }));
  hit.rotation.x = Math.PI / 2; hit.position.set(x, y, z + 1);
  hit.userData = { type: 'screw', id, dir, vis: s };
  group.add(hit);
  return hit;
}

const SOCKET_H = 20;

// ── 제어판 기구(소켓 베이스) ──
export function buildPanelElement(el) {
  const kind = SOCKET_OF(el.id);
  const geo = socketGeometry(kind, el.w, el.h);
  const g = new THREE.Group();
  g.userData = { type: 'panelEl', id: el.id, kind, w: geo.w, h: geo.h, screws: {} };
  const { w, h } = geo;
  const prefix = (n) => (kind === 'FUSE' ? n : `${el.id}.${n}`);
  if (kind === '12P' || kind === '8P') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, SOCKET_H), MAT.black);
    body.position.z = SOCKET_H / 2; g.add(body);
    // 단자부 단차
    for (const sy of [1, -1]) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(w - 2, 12, 3), MAT.dark);
      step.position.set(0, sy * (h / 2 - 7), SOCKET_H + 0.2); g.add(step);
    }
    // 중앙 삽입구
    const r = kind === '12P' ? 15 : 13;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2.2, 28), M(0x3a3b40));
    ring.rotation.x = Math.PI / 2; ring.position.z = SOCKET_H + 1; g.add(ring);
    const n = kind === '12P' ? 12 : 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.PI / 2 + Math.PI / n;
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.6, 8), MAT.brass);
      hole.rotation.x = Math.PI / 2; hole.position.set(Math.cos(a) * (r - 4.5), Math.sin(a) * (r - 4.5), SOCKET_H + 2.2); g.add(hole);
    }
    const key = new THREE.Mesh(new THREE.BoxGeometry(3, 5, 0.8), MAT.black); // 홈(아래)
    key.position.set(0, -3.5, SOCKET_H + 2.2); g.add(key);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.8, 16), MAT.black);
    hub.rotation.x = Math.PI / 2; hub.position.z = SOCKET_H + 2.2; g.add(hub);
    // 하측부 ▲ 표시
    const tri = labelPlane('▼홈', 12, 5, { bg: null, fg: '#aaa' }); tri.position.set(0, -r - 4, SOCKET_H + 0.3); g.add(tri);
    for (const p of geo.pins) {
      g.userData.screws[prefix(p.n)] = addScrew(g, prefix(p.n), p.x, p.y, SOCKET_H + 2.4, p.dir, 2.5);
      const num = labelPlane(String(p.n), 6, 5, { bg: null, fg: '#ffffff' });
      num.position.set(p.x, p.y - p.dir * 7.5, SOCKET_H + 0.35); g.add(num);
    }
    const lb = labelPlane(el.id, Math.min(w - 8, 30), 9, { bg: '#fffbe6' });
    lb.position.set(0, r + 6.5 > h / 2 - 14 ? 0 : r + 6, SOCKET_H + 2.5);
    if (r + 6.5 > h / 2 - 14) { lb.position.set(0, 0, SOCKET_H + 2.7); }
    g.add(lb); g.userData.label = lb;
  } else if (kind === 'MCCB') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 34), M(0xdedfe2));
    body.position.z = 17; g.add(body);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w - 12, h - 34, 10), M(0xcfd1d5));
    top.position.z = 39; g.add(top);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(12, 16, 12), MAT.black);
    lever.position.set(0, -4, 48); g.add(lever); g.userData.lever = lever;
    const lb = labelPlane('MCCB', 30, 8, { bg: '#fffbe6' }); lb.position.set(0, 12, 44.2); g.add(lb);
    for (const p of geo.pins) {
      const well = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 20), MAT.dark);
      well.position.set(p.x, p.y, 10.5); g.add(well);
      g.userData.screws[prefix(p.n)] = addScrew(g, prefix(p.n), p.x, p.y, 21.5, p.dir, 3.2);
    }
    // 단자부 노출을 위해 몸체 위/아래 살짝 깎기 표현
    body.scale.y = (h - 26) / h;
  } else if (kind === 'FUSE') {
    for (const sx of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(w / 2 - 2, h, 14), M(0xece9df));
      base.position.set((sx * w) / 4, 0, 7); g.add(base);
      for (const sy of [1, -1]) {
        const clip = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 8), MAT.brass);
        clip.position.set((sx * w) / 4, sy * (h / 2 - 17), 17); g.add(clip);
      }
    }
    const lb = labelPlane('F', 8, 7, { bg: '#fffbe6' }); lb.position.set(0, 0, 14.3); g.add(lb);
    for (const p of geo.pins) g.userData.screws[p.n] = addScrew(g, p.n, p.x, p.y, 15, p.dir, 2.6);
  } else if (kind === 'TB20') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 14), MAT.black);
    body.position.z = 7; g.add(body);
    const pitch = w / 20;
    for (let i = 0; i <= 20; i++) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1, h, 6), MAT.dark);
      wall.position.set(-w / 2 + i * pitch, 0, 16); g.add(wall);
    }
    const mid = new THREE.Mesh(new THREE.BoxGeometry(w, 5, 5), M(0xf4f4ee));
    mid.position.z = 15.5; g.add(mid);
    for (const p of geo.pins) {
      const id = `${el.id}.${p.n}`;
      g.userData.screws[id] = addScrew(g, id, p.x, p.y, 14.6, p.dir, 2.4);
    }
    for (let i = 0; i < 20; i += 1) {
      const num = labelPlane(String(i + 1), pitch - 2, 4.4, { bg: null, fg: '#222' });
      num.position.set(-w / 2 + pitch * (i + 0.5), 0, 18.1); g.add(num);
    }
    const lb = labelPlane(el.id, 22, 8, { bg: '#fffbe6' }); lb.position.set(-w / 2 - 13, 0, 1); g.add(lb);
  }
  g.traverse((o) => { if (o.isMesh && o.material.visible !== false) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ── 소켓에 꽂는 부품 ──
export function buildDevice(devKind, socketKind, w, h, label) {
  const g = new THREE.Group();
  g.userData = { type: 'device', devKind };
  const info = DEVICE_INFO[devKind];
  if (devKind === 'FUSE') {
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, h - 26, 14), M(0xf7f7f2, { roughness: 0.2 }));
      f.position.set((sx * w) / 4, 0, 19); g.add(f);
      for (const sy of [1, -1]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 5, 14), MAT.metal);
        cap.position.set((sx * w) / 4, sy * ((h - 26) / 2 - 2), 19); g.add(cap);
      }
    }
    return g;
  }
  const bw = Math.min(w - 4, socketKind === '12P' ? 46 : 36), bh = Math.min(h - 26, socketKind === '12P' ? 44 : 38);
  const depth = devKind === 'MC' || devKind === 'EOCR' ? 52 : 58;
  const body = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, depth), M(info.color, { roughness: 0.35, transparent: devKind === 'RELAY', opacity: devKind === 'RELAY' ? 0.82 : 1 }));
  body.position.z = SOCKET_H + 2 + depth / 2; g.add(body);
  const zf = SOCKET_H + 2 + depth + 0.3;
  const face = labelPlane(label, bw - 6, 9, { bg: '#ffffff' }); face.position.set(0, bh / 2 - 8, zf); g.add(face);
  const names = { MC: 'MC', EOCR: 'EOCR', RELAY: 'RELAY', TIMER: 'TIMER', FR: 'FLICKER', FLS: 'FLOATLESS' };
  const sub = labelPlane(names[devKind], bw - 8, 5, { bg: null, fg: devKind === 'TIMER' || devKind === 'FR' || devKind === 'EOCR' ? '#eee' : '#333' });
  sub.position.set(0, -bh / 2 + 5, zf); g.add(sub);
  if (devKind === 'TIMER' || devKind === 'FR') {
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 3, 24), M(0xe8e8e8));
    dial.rotation.x = Math.PI / 2; dial.position.set(0, -3, zf + 1); g.add(dial);
    const ptr = new THREE.Mesh(new THREE.BoxGeometry(1.4, 8, 1), M(0xd22));
    ptr.position.set(0, 0, zf + 3); g.add(ptr);
  }
  // 동작 표시 LED
  const led = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshStandardMaterial({ color: 0x331111, emissive: 0x000000 }));
  led.position.set(bw / 2 - 5, bh / 2 - 17, zf); g.add(led);
  g.userData.led = led;
  if (devKind === 'MC') {
    const plunger = new THREE.Mesh(new THREE.BoxGeometry(14, 10, 6), M(0x333));
    plunger.position.set(0, -4, zf + 2); g.add(plunger); g.userData.plunger = plunger; g.userData.pz = zf + 2;
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ── 작업판 기구 ──
export function buildBox(box, family) {
  const g = new THREE.Group();
  g.userData = { type: 'box', id: box.id, kind: box.kind, screws: {}, parts: {} };
  if (box.kind === 'octbox') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(52, 52, 40, 8), MAT.boxGray);
    body.rotation.x = Math.PI / 2; body.rotation.y = Math.PI / 8; body.position.z = 20; g.add(body);
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(50, 50, 2, 8), M(0xd6d8db, { metalness: 0.4 }));
    cover.rotation.x = Math.PI / 2; cover.rotation.y = Math.PI / 8; cover.position.z = 41; g.add(cover);
    const lb = labelPlane('J', 24, 24, { bg: null, fg: '#333' }); lb.position.z = 42.2; g.add(lb);
    g.userData.w = 100; g.userData.h = 100;
  } else if (box.kind === 'swbox') {
    const n = box.items.length;
    const { w, h } = BOX_SIZE.swbox(n, box.orient);
    g.userData.w = w; g.userData.h = h;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 50), MAT.boxGray);
    body.position.z = 25; g.add(body);
    box.items.forEach((it, i) => {
      const off = (i - (n - 1) / 2) * 70;
      const cx = box.orient === 'h' ? off : 0, cy = box.orient === 'h' ? 0 : -off;
      const fd = FIELD_DEV[it];
      const part = new THREE.Group(); part.position.set(cx, cy, 50); g.add(part);
      g.userData.parts[it] = part;
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 4, 24), MAT.metal);
      bezel.rotation.x = Math.PI / 2; bezel.position.z = 2; part.add(bezel);
      if (fd.kind === 'pb') {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 10, 24), M(fd.color, { roughness: 0.3 }));
        cap.rotation.x = Math.PI / 2; cap.position.z = 8; part.add(cap);
        cap.userData = { type: 'fieldDev', id: it }; part.userData.cap = cap;
      } else if (fd.kind === 'lamp') {
        const mat = new THREE.MeshStandardMaterial({ color: fd.color, roughness: 0.2, transparent: true, opacity: 0.85, emissive: fd.color, emissiveIntensity: 0.03 });
        const dome = new THREE.Mesh(new THREE.SphereGeometry(11, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
        dome.rotation.x = Math.PI / 2; dome.position.z = 4; part.add(dome); part.userData.lamp = dome;
        const pl = new THREE.PointLight(fd.color, 0, 260, 1.6); pl.position.z = 26; part.add(pl); part.userData.light = pl;
      } else if (fd.kind === 'ss') {
        const knob = new THREE.Group(); knob.position.z = 4; part.add(knob);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 8, 24), MAT.black);
        base.rotation.x = Math.PI / 2; base.position.z = 4; knob.add(base);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(5, 24, 8), M(0x444));
        bar.position.z = 11; knob.add(bar);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(5, 7, 8.4), M(0xffffff)); tip.position.set(0, 8.5, 11); knob.add(tip);
        part.userData.knob = knob;
        base.userData = bar.userData = { type: 'fieldDev', id: it };
        const m = labelPlane('M', 7, 7, { bg: null, fg: '#111' }); m.position.set(-17, 16, 0.4); part.add(m);
        const a = labelPlane('A', 7, 7, { bg: null, fg: '#111' }); a.position.set(17, 16, 0.4); part.add(a);
      } else if (fd.kind === 'bz') {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 9, 24), MAT.black);
        b.rotation.x = Math.PI / 2; b.position.z = 7; part.add(b);
        for (let k = 0; k < 6; k++) {
          const hole = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.4, 8), M(0x777));
          hole.rotation.x = Math.PI / 2; hole.position.set(Math.cos(k) * 6, Math.sin(k) * 6, 11.7); part.add(hole);
        }
        part.userData.bz = b;
      } else if (fd.kind === 'cap') {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 3, 24), M(0x888b90));
        c.rotation.x = Math.PI / 2; c.position.z = 4; part.add(c);
      }
      const lb = labelPlane(it, 22, 8, { bg: '#fffbe6' });
      lb.position.set(box.orient === 'h' ? cx : -w / 2 - 14, box.orient === 'h' ? h / 2 + 7 : cy, 1); g.add(lb);
      // 결선 단자
      fd.pins.forEach((p, k) => {
        const id = `${it}.${p}`;
        const px = box.orient === 'h' ? cx - 10 + k * 10 : w / 2 - 8;
        const py = box.orient === 'h' ? -h / 2 + 8 : cy + 10 - k * 10;
        const s = addScrew(g, id, px, py, 51, 1, 2.6);
        g.userData.screws[id] = s;
        const pl = labelPlane(p, 6, 5, { bg: null, fg: '#000' });
        pl.position.set(px - (box.orient === 'h' ? 0 : 7), py - (box.orient === 'h' ? -7 : 0), 50.4); g.add(pl);
      });
    });
  } else if (box.kind === 'tb') {
    const pins = BOARD_TB_PINS(box.id, family);
    const vertical = !!box.vertical;
    const { w, h } = BOX_SIZE.tb(4, vertical);
    g.userData.w = w; g.userData.h = h;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 16), MAT.black); body.position.z = 8; g.add(body);
    for (let i = 0; i < 4; i++) {
      const off = (i - 1.5) * 15;
      const px = vertical ? 0 : off, py = vertical ? -off : 0;
      const p = pins[i];
      if (p) {
        const id = `${box.id}.${p}`;
        g.userData.screws[id] = addScrew(g, id, px, py, 16.8, 1, 3.4);
        const pl = labelPlane(p.replace(/([ab])$/, ''), 13, 7, { bg: '#ffffff' });
        pl.position.set(vertical ? w / 2 + 9 : px, vertical ? py : -h / 2 - 6, 1); g.add(pl);
      } else {
        const s = screwMesh(3.4); s.position.set(px, py, 16.8); g.add(s);
      }
    }
    const lb = labelPlane(box.id, 24, 9, { bg: '#fffbe6' });
    lb.position.set(vertical ? -w / 2 - 15 : 0, vertical ? 0 : h / 2 + 8, 1); g.add(lb);
  }
  g.traverse((o) => { if (o.isMesh && o.material.visible !== false) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ── 전선관 ──
export const CONDUIT = {
  PE: { name: '① PE 전선관', color: 0xe9e4d6, r: 10, css: '#cfc9b6' },
  CD: { name: '② 플렉시블(CD) 전선관', color: 0x2a2a2a, r: 10, css: '#333' },
  CABLE: { name: '③ 케이블', color: 0x4b4f55, r: 6.5, css: '#6a6f77' },
};

export function roundedPath(pts, radius = 60, z = 12) {
  const path = new THREE.CurvePath();
  const v = pts.map((p) => new THREE.Vector3(p[0], p[1], z));
  let cur = v[0].clone();
  for (let i = 1; i < v.length; i++) {
    if (i === v.length - 1) { path.add(new THREE.LineCurve3(cur, v[i])); break; }
    const a = v[i - 1], b = v[i], c = v[i + 1];
    const r = Math.min(radius, a.distanceTo(b) / 2, b.distanceTo(c) / 2);
    const p1 = b.clone().add(a.clone().sub(b).normalize().multiplyScalar(r));
    const p2 = b.clone().add(c.clone().sub(b).normalize().multiplyScalar(r));
    if (cur.distanceTo(p1) > 0.01) path.add(new THREE.LineCurve3(cur, p1));
    path.add(new THREE.QuadraticBezierCurve3(p1, b, p2));
    cur = p2;
  }
  return path;
}

export function buildConduit(type, pts, opts = {}) {
  const def = CONDUIT[type];
  const curve = roundedPath(pts, type === 'CABLE' ? 40 : 100, def.r + 1);
  const len = curve.getLength();
  const seg = Math.max(8, Math.round(len / 8));
  const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: type === 'PE' ? 0.35 : 0.7, transparent: true, opacity: opts.opacity ?? 1 });
  const g = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, def.r, 12, false), mat);
  tube.castShadow = true; g.add(tube);
  if (type === 'CD') {
    // 주름(코러게이트) 표현
    const n = Math.floor(len / 9);
    const ringGeo = new THREE.TorusGeometry(def.r + 0.6, 1.1, 6, 14);
    const inst = new THREE.InstancedMesh(ringGeo, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8, transparent: true, opacity: opts.opacity ?? 1 }), n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const p = curve.getPointAt(u), t = curve.getTangentAt(u);
      q.setFromUnitVectors(zAxis, t);
      m4.compose(p, q, new THREE.Vector3(1, 1, 1)); inst.setMatrixAt(i, m4);
    }
    g.add(inst);
  }
  g.userData = { curve, len, tube };
  return g;
}

export function buildSaddle(type) {
  const r = CONDUIT[type].r;
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(r + 1.2, 1.2, 6, 16, Math.PI), MAT.metal);
  band.rotation.y = Math.PI / 2; band.rotation.z = 0; band.position.z = 1.5;
  // 반원 밴드: xz 평면에 세우기
  band.rotation.set(Math.PI / 2, 0, 0);
  const holder = new THREE.Group(); holder.add(band); holder.scale.set(1, 1, 1);
  band.scale.set(1, 1, 5);
  g.add(holder);
  for (const s of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(9, 12, 1.6), MAT.metal);
    foot.position.set(s * (r + 5.5), 0, 1); g.add(foot);
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 2, 10), M(0x555, { metalness: 0.8 }));
    sc.rotation.x = Math.PI / 2; sc.position.set(s * (r + 5.5), 0, 2.4); g.add(sc);
  }
  return g;
}

export function buildConnector(type) {
  const r = CONDUIT[type].r;
  const g = new THREE.Group();
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(r + 4, r + 4, 10, 6), type === 'CABLE' ? M(0xd9d9d9) : M(0x8f9499, { metalness: 0.6 }));
  g.add(nut);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(r + 1.5, r + 1.5, 20, 16), M(0x6d7278, { metalness: 0.5 }));
  g.add(neck);
  return g;
}

export function buildMotor(label) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(38, 38, 80, 24), M(0x2f6fb3, { roughness: 0.4 }));
  body.rotation.z = Math.PI / 2; body.position.z = 42; g.add(body);
  for (let i = -3; i <= 3; i++) {
    const fin = new THREE.Mesh(new THREE.TorusGeometry(38.5, 1.2, 6, 24), M(0x285f9a));
    fin.rotation.y = Math.PI / 2; fin.position.set(i * 10, 0, 42); g.add(fin);
  }
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 30, 12), MAT.metal);
  shaft.rotation.z = Math.PI / 2; shaft.position.set(55, 0, 42); g.add(shaft);
  const fan = new THREE.Group(); fan.position.set(72, 0, 42); g.add(fan);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(3, 34, 9), M(0xf0b429));
    blade.position.y = 17; const h = new THREE.Group(); h.add(blade); h.rotation.x = (i * Math.PI) / 2; fan.add(h);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(70, 80, 6), MAT.dark); base.position.z = 3; g.add(base);
  const lb = labelPlane(label, 26, 12, { bg: '#ffffff' }); lb.position.set(0, -52, 1); g.add(lb);
  g.userData.fan = fan;
  return g;
}
