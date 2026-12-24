// 기구 정의 (순수 데이터 — three.js 비의존)
// 좌표 단위: mm. 제어판 원점 = 제어판 중심, x 오른쪽, y 위쪽.

export const WIRE_COLORS = {
  brown: { name: '갈색 2.5㎟ (L1)', hex: 0x7a4a24, css: '#7a4a24', size: 2.5 },
  black: { name: '흑색 2.5㎟ (L2)', hex: 0x1b1b1b, css: '#1b1b1b', size: 2.5 },
  gray: { name: '회색 2.5㎟ (L3)', hex: 0x8d8d8d, css: '#8d8d8d', size: 2.5 },
  gy: { name: '녹색-황색 2.5㎟ (PE)', hex: 0x3fae3f, css: '#3fae3f', size: 2.5, stripe: 0xf2d21b },
  yellow: { name: '황색 1.5㎟ (보조)', hex: 0xf2d21b, css: '#f2d21b', size: 1.5 },
};

// 소켓/기구 종류
export const SOCKET_OF = (id) => {
  if (/^MC\d/.test(id) || id === 'EOCR') return '12P';
  if (/^(X\d?|T\d?|FR|FLS)$/.test(id)) return '8P';
  if (/^TB[56]$/.test(id)) return 'TB20';
  if (id === 'F') return 'FUSE';
  if (id === 'MCCB') return 'MCCB';
  return null;
};

export const DEVICE_OF = (id) => {
  if (/^MC\d/.test(id)) return 'MC';
  if (id === 'EOCR') return 'EOCR';
  if (/^X\d?$/.test(id)) return 'RELAY';
  if (/^T\d?$/.test(id)) return 'TIMER';
  if (id === 'FR') return 'FR';
  if (id === 'FLS') return 'FLS';
  if (id === 'F') return 'FUSE';
  return null; // TB, MCCB 는 조립 대상 아님(처음부터 설치)
};

export const DEVICE_INFO = {
  MC: { name: '전자접촉기 (12P)', color: 0xe9e9e4 },
  EOCR: { name: 'EOCR (12P)', color: 0x2f5d8a },
  RELAY: { name: '릴레이 (8P)', color: 0xdfe6ee },
  TIMER: { name: '타이머 (8P)', color: 0x2c2c2c },
  FR: { name: '플리커릴레이 (8P)', color: 0x3a3a3a },
  FLS: { name: '플로트레스 스위치 (8P)', color: 0xd8d2c4 },
  FUSE: { name: '퓨즈 (2개)', color: 0xffffff },
};

// 기구 내부 결선 (소켓 핀 번호 기준)
// t: coil(부하) | a | b | ta(한시a) | tb(한시b) | fa | fb(플리커) | thru(항상 도통) | eocrB | eocrA | flsA | flsB
export const ELEMENTS = {
  MC: [
    { t: 'a', p: [1, 7], main: true }, { t: 'a', p: [2, 8], main: true }, { t: 'a', p: [3, 9], main: true },
    { t: 'a', p: [4, 10] }, { t: 'b', p: [5, 11] }, { t: 'coil', p: [6, 12] },
  ],
  EOCR: [
    { t: 'thru', p: [1, 7] }, { t: 'thru', p: [2, 8] }, { t: 'thru', p: [3, 9] },
    { t: 'thru', p: [10, 11] }, { t: 'eocrB', p: [10, 4] }, { t: 'eocrA', p: [11, 5] }, { t: 'coil', p: [6, 12] },
  ],
  RELAY: [{ t: 'coil', p: [2, 7] }, { t: 'a', p: [1, 3] }, { t: 'b', p: [1, 4] }, { t: 'a', p: [8, 6] }, { t: 'b', p: [8, 5] }],
  TIMER: [{ t: 'coil', p: [2, 7] }, { t: 'a', p: [1, 3] }, { t: 'ta', p: [8, 6] }, { t: 'tb', p: [8, 5] }],
  FR: [{ t: 'coil', p: [2, 7] }, { t: 'fa', p: [8, 6] }, { t: 'fb', p: [8, 5] }],
  FLS: [{ t: 'coil', p: [5, 6] }, { t: 'flsA', p: [4, 3] }, { t: 'flsB', p: [4, 2] }],
};

export const PIN_ROLE = {
  MC: { 1: 'L1', 2: 'L2', 3: 'L3', 4: 'a', 5: 'b', 6: '코일', 7: 'U', 8: 'V', 9: 'W', 10: 'a', 11: 'b', 12: '코일' },
  EOCR: { 1: 'L1', 2: 'L2', 3: 'L3', 4: '96', 5: '98', 6: '전원', 7: 'U', 8: 'V', 9: 'W', 10: '95', 11: '97', 12: '전원' },
  RELAY: { 1: '공통', 2: '코일', 3: 'a', 4: 'b', 5: 'b', 6: 'a', 7: '코일', 8: '공통' },
  TIMER: { 1: '순시공통', 2: '전원', 3: '순시a', 4: '-', 5: '한시b', 6: '한시a', 7: '전원', 8: '한시공통' },
  FR: { 1: '-', 2: '전원', 3: '-', 4: '-', 5: 'b', 6: 'a', 7: '전원', 8: '공통' },
  FLS: { 1: 'E3', 2: 'b', 3: 'a', 4: '공통', 5: '전원', 6: '전원', 7: 'E1', 8: 'E2' },
};

// 단자(나사) 로컬 좌표 생성 — rot: 0 | 180 (홈 아래 = 0)
export function socketGeometry(kind, w, h) {
  const pins = [];
  if (kind === '12P') {
    w = w || 52; h = h || 78;
    const pitch = (w - 10) / 5;
    for (let i = 0; i < 6; i++) {
      pins.push({ n: i + 1, x: -(w - 10) / 2 + i * pitch, y: h / 2 - 7, dir: 1 });
      pins.push({ n: i + 7, x: -(w - 10) / 2 + i * pitch, y: -h / 2 + 7, dir: -1 });
    }
  } else if (kind === '8P') {
    w = w || 42; h = h || 70;
    const pitch = (w - 10) / 3;
    const top = [6, 5, 4, 3], bot = [7, 8, 1, 2];
    for (let i = 0; i < 4; i++) {
      pins.push({ n: top[i], x: -(w - 10) / 2 + i * pitch, y: h / 2 - 7, dir: 1 });
      pins.push({ n: bot[i], x: -(w - 10) / 2 + i * pitch, y: -h / 2 + 7, dir: -1 });
    }
  } else if (kind === 'MCCB') {
    w = w || 60; h = h || 75;
    const pitch = Math.min(18, (w - 12) / 2);
    for (let i = 0; i < 3; i++) {
      pins.push({ n: i + 1, x: (i - 1) * pitch, y: h / 2 - 7, dir: 1 });
      pins.push({ n: i + 4, x: (i - 1) * pitch, y: -h / 2 + 7, dir: -1 });
    }
  } else if (kind === 'FUSE') {
    w = w || 36; h = h || 60;
    // F1(왼쪽) F2(오른쪽): .1 = 1차(위), .2 = 2차(아래)
    pins.push({ n: 'F1.1', x: -w / 4, y: h / 2 - 6, dir: 1 });
    pins.push({ n: 'F1.2', x: -w / 4, y: -h / 2 + 6, dir: -1 });
    pins.push({ n: 'F2.1', x: w / 4, y: h / 2 - 6, dir: 1 });
    pins.push({ n: 'F2.2', x: w / 4, y: -h / 2 + 6, dir: -1 });
  } else if (kind === 'TB20') {
    w = w || 250; h = h || 30;
    const pitch = w / 20;
    for (let i = 0; i < 20; i++) {
      const x = -w / 2 + pitch * (i + 0.5);
      pins.push({ n: `${i + 1}:a`, x, y: h / 2 - 6, dir: 1 }); // 위쪽 나사
      pins.push({ n: `${i + 1}:b`, x, y: -h / 2 + 6, dir: -1 }); // 아래쪽 나사
    }
  }
  return { w, h, pins };
}

// 필드(작업판) 기구
export const FIELD_DEV = {
  PB0: { kind: 'pb', color: 0xd22a2a, contact: 'b', name: '푸시버튼(적) PB0', pins: ['1', '2'] },
  PB1: { kind: 'pb', color: 0x22a33a, contact: 'a', name: '푸시버튼(녹) PB1', pins: ['1', '2'] },
  PB2: { kind: 'pb', color: 0x22a33a, contact: 'a', name: '푸시버튼(녹) PB2', pins: ['1', '2'] },
  SS: { kind: 'ss', name: '셀렉터 스위치 SS', pins: ['C', 'A', 'M'] },
  RL: { kind: 'lamp', color: 0xff3030, name: '램프(적) RL', pins: ['1', '2'] },
  GL: { kind: 'lamp', color: 0x30ff50, name: '램프(녹) GL', pins: ['1', '2'] },
  YL: { kind: 'lamp', color: 0xffd020, name: '램프(황) YL', pins: ['1', '2'] },
  WL: { kind: 'lamp', color: 0xffffff, name: '램프(백) WL', pins: ['1', '2'] },
  BZ: { kind: 'bz', name: '부저 BZ', pins: ['1', '2'] },
  CAP: { kind: 'cap', name: '홀마개', pins: [] },
};

export const BOARD_TB_PINS = (id, family) => {
  if (id === 'TB1') return ['L1', 'L2', 'L3', 'PE'];
  if (id === 'TB2' || id === 'TB3') return ['U', 'V', 'W', 'PE'];
  if (id === 'TB4') return family === 'A' ? ['E1', 'E2', 'E3'] : ['LS1a', 'LS1b', 'LS2a', 'LS2b'];
  return [];
};

export const BOX_SIZE = {
  swbox: (n, orient) => (orient === 'h' ? { w: 70 * n, h: 70 } : { w: 70, h: 70 * n }),
  octbox: () => ({ w: 100, h: 100 }),
  tb: (n, vertical) => (vertical ? { w: 30, h: 15 * n + 10 } : { w: 15 * n + 10, h: 30 }),
};
