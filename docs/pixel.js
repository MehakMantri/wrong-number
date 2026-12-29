// All the pixel art on the page, drawn in code: the rooftops, the phone wire, the callers and their rooms.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rand = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

const LOOK = {
  light: { sky: ['#74cbc2', '#9ddccb', '#c9ebc9', '#fbe9b4', '#fccf97'], far: '#a9cdb6', far2: '#8dbba9', walls: ['#ef8b8f', '#f4bf55', '#6fa3dd', '#7fc495', '#f29b6b', '#b79be0'], shade: .82, win: '#35566a', lit: '#35566a', wire: '#24474a', orb: '#fff6d6', tank: '#2d3f4a', bird: '#24474a' },
  dark: { sky: ['#0d0b22', '#171139', '#2c1b58', '#5a2b6b', '#a5486c'], far: '#2a1a4d', far2: '#211540', walls: ['#4a2a5c', '#3a2c66', '#2c3568', '#2f2a5a', '#52305a', '#3b2456'], shade: .78, win: '#1a1236', lit: '#ffc861', wire: '#0a0819', orb: '#f7ecc4', tank: '#150f2e', bird: '#0a0819' },
};
const mix = (h, k) => `rgb(${rgb(h).map(v => Math.round(v * k)).join()})`;

// The sky, the rooftops and the wire. state() says what the call is doing, so the wire can carry it.
// size: draw once at a fixed size, for a picture to share, instead of filling the page and moving.
export function rooftops(canvas, theme, state, size) {
  const g = canvas.getContext('2d'), base = document.createElement('canvas'), b = base.getContext('2d');
  let W, H, look, windows, poles, clothes, last = -1;
  const wireY = (x, k) => { const i = Math.max(0, poles.findIndex((p, n) => x >= p.x && x <= (poles[n + 1]?.x ?? 1e9))), p = poles[i], q = poles[i + 1] ?? p, u = q === p ? 0 : (x - p.x) / (q.x - p.x); return Math.round(p.y + (q.y - p.y) * u + 4 * u * (1 - u) * (9 + k * 3) + k * 4); };

  function build() {
    if (!size && !canvas.clientWidth) return;
    const px = size ? 5 : innerWidth < 700 ? 3 : 4;
    W = Math.ceil((size?.w ?? canvas.clientWidth) / px); H = Math.ceil((size?.h ?? canvas.clientHeight) / px);
    canvas.width = base.width = W; canvas.height = base.height = H;
    look = LOOK[theme()]; const r = rand(71), dark = theme() === 'dark';
    const img = b.createImageData(W, H), stops = look.sky.map(rgb), n = stops.length - 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = Math.min(.999, y / (H * .86)) * n, i = Math.floor(v), c = stops[Math.min(n, i + (v - i > BAYER[(y & 3) * 4 + (x & 3)] ? 1 : 0))];
      img.data.set([...c, 255], (y * W + x) * 4);
    }
    b.putImageData(img, 0, 0);
    const R = (c, x, y, w, h) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    if (dark) for (let i = 0; i < W * H / 800; i++) { const u = r(), v = r() * .55, c = r() > .8 ? '#fff3cf' : '#8f86c9'; if (v < .15 || u < .08 || u > .52) R(c, u * W, v * H, 1, 1); } // none behind the words
    const slim = !size && innerWidth <= 900, ox = W * (dark ? size ? .46 : slim ? .9 : +(canvas.dataset?.moonx ?? .72) : .56), oy = H * (dark ? size ? .075 : slim ? +(canvas.dataset?.moon ?? .44) : .17 : .64), or = dark ? 9 : 15; b.fillStyle = look.orb;
    for (let y = -or; y <= or; y++) for (let x = -or; x <= or; x++) if (x * x + y * y <= or * or && !(dark && (x - 5) ** 2 + (y + 2) ** 2 <= 60)) b.fillRect(Math.round(ox) + x, Math.round(oy) + y, 1, 1);
    for (const [c, top, step] of [[look.far, .68, 17], [look.far2, .75, 23]]) for (let x = -4; x < W;) { const w = step * (.6 + r()), h = H * (1 - top) * (.7 + r() * .5); R(c, x, H - h, w, h); if (r() > .5) R(c, x + w * .3, H - h - 4, 5, 4); x += w; }
    // Near houses: flat roofs, water tanks, dishes, washing lines.
    windows = []; clothes = [];
    for (let x = -6, i = 0; x < W; i++) {
      const w = 34 + Math.floor(r() * 26), h = Math.floor(H * (.13 + r() * .11)) + 8, y = H - h, c = look.walls[i % look.walls.length];
      R(c, x, y, w, h); R(mix(c, look.shade), x + w - 5, y, 5, h); R(mix(c, .68), x, y, w, 2); R(mix(c, look.shade), x - 1, y - 3, w + 2, 3);
      for (let wy = y + 8; wy < H - 6; wy += 14) for (let wx = x + 5; wx < x + w - 12; wx += 13) { windows.push({ x: wx, y: wy, on: r() > .45, seed: r() }); R(mix(c, .68), wx - 1, wy - 1, 9, 10); R(look.win, wx, wy, 7, 8); R(mix(c, look.shade), wx - 1, wy + 9, 9, 1); }
      const kind = i % 4;
      if (kind === 0) { R(look.tank, x + 6, y - 15, 13, 10); R(look.tank, x + 9, y - 17, 7, 2); R(mix(look.tank, 1.5), x + 8, y - 13, 1, 7); R(look.tank, x + 7, y - 5, 2, 2); R(look.tank, x + 16, y - 5, 2, 2); }
      if (kind === 1) { const d = x + w - 16; R(look.tank, d + 4, y - 8, 1, 5); for (let k = 0; k < 7; k++) R('#e9eef0', d + k, y - 14 + Math.floor(k * .8), 7 - k, 1); R(look.tank, d + 6, y - 14, 1, 2); }
      if (kind === 2) clothes.push({ x: x + 5, y: y - 14, w: w - 12 });
      if (kind === 3) { R(mix(c, .75), x + 5, y - 13, 15, 10); R(mix(c, .55), x + 10, y - 10, 5, 7); }
      x += w + 1;
    }
    for (const c of clothes) { R(look.wire, c.x, c.y, 1, 11); R(look.wire, c.x + c.w, c.y, 1, 11); R(look.wire, c.x, c.y, c.w, 1); }
    const gap = Math.max(88, W / 3.4); poles = [];
    for (let x = -14, i = 0; x < W + gap; x += gap, i++) poles.push({ x: Math.round(x), y: Math.round(H * +(canvas.dataset?.wire ?? .66)) + (i % 2 ? -5 : 3) });
    for (const p of poles) { R(look.wire, p.x, p.y - 3, 2, H); R(look.wire, p.x - 5, p.y, 12, 1); R(look.wire, p.x - 5, p.y + 4, 12, 1); }
    b.fillStyle = look.wire; for (let k = 0; k < 2; k++) for (let x = 0; x < W; x++) b.fillRect(x, wireY(x, k), 1, dark ? 1 : 2); // thicker by day, when the sky is bright
    last = -1; frame(0);
  }

  function frame(ms) {
    const t = calm.matches ? 0 : ms / 1000, tick = Math.floor(t * 12);
    if (tick === last) return; last = tick;
    const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); }, s = state();
    g.drawImage(base, 0, 0);
    for (const w of windows) if (w.on && Math.sin(t * .3 + w.seed * 40) > -.92) { R(look.lit, w.x, w.y, 7, 8); if (look === LOOK.dark) { R('#ffe4a3', w.x, w.y, 3, 3); R(look.win, w.x + 3, w.y, 1, 8); } else R('#7fb3c4', w.x + 1, w.y + 1, 2, 4); }
    const cols = ['#f45d5d', '#ffd15c', '#fff', '#4fb7c9', '#c78bea'];
    for (const c of clothes) for (let i = 0, x = c.x + 3; x < c.x + c.w - 5; i++, x += 8) { const h = 6 + i % 3, sway = Math.round(Math.sin(t * 1.8 + x * .2) * .8); R(cols[(i + c.x) % 5 | 0] ?? '#fff', x, c.y + 1, 6, h - 2); R(cols[(i + c.x) % 5 | 0] ?? '#fff', x + sway, c.y + h - 1, 6, 2); }
    // A kite, because this is a rooftop.
    const wide = canvas.clientWidth > 1150, kx = W * .95 + Math.sin(t * .5) * 4, ky = H * .34 + Math.cos(t * .8) * 4;
    if (wide) for (let i = -5; i <= 5; i++) { const w = 5 - Math.abs(i); R(i < 0 ? '#e5383b' : '#ffb52e', kx - w, ky + i, w * 2 + 1, 1); }
    if (wide) for (let i = 1; i < 24; i++) R(look.wire, kx + 2 - i * .25 + Math.sin(t * 2 + i * .5), ky + 5 + i * 2, 1, 1);
    // Birds on the wire. They duck when a call goes past.
    for (const [u, k] of [[.13, 0], [.15, 0], [.62, 1], [.81, 0], [.835, 0]]) { const x = Math.round(W * u), hop = Math.sin(t * 1.3 + u * 60) > .96 ? 1 : 0, y = wireY(x, k) - 4 - hop; R(look.bird, x, y, 3, 3); R(look.bird, x + (u * 100 % 2 > 1 ? 3 : -1), y, 1, 1); R(look.bird, x + 1, y + 3, 1, 1); }
    // The call itself: beats of sound along the wire, red once the bot has got it wrong.
    const n = s.playing ? 7 : 2, col = s.wrong ? '#ff3b3b' : s.who === 'agent' ? (look === LOOK.dark ? '#7fe3ff' : '#0b6fd0') : '#ffffff';
    for (let i = 0; i < n; i++) { const dir = s.who === 'agent' ? -1 : 1, u = ((t * (s.playing ? .16 : .06) + i / n) % 1 + 1) % 1, x = Math.round((dir > 0 ? u : 1 - u) * W), h = s.playing ? 3 + (i * 7 % 5) : 3; for (let k = -3; k <= 3; k++) { const y = wireY(Math.min(W - 1, Math.max(0, x + k * 2)), 0), z = Math.max(1, h - Math.abs(k)); R(col, x + k * 2, y - (z >> 1), 1, z); } }
  }
  if (size) { build(); return; }
  let alive = true; new IntersectionObserver(([e]) => { alive = e.isIntersecting; }).observe(canvas);
  const loop = ms => { if (W && alive && !document.hidden) frame(ms); requestAnimationFrame(loop); };
  new ResizeObserver(build).observe(canvas); requestAnimationFrame(loop);
  return { rebuild: build };
}

// Six rooms, 64 by 52. Each caller is drawn at their window, mid-call.
const S = { a: ['#c98a5e', '#a86d45'], b: ['#8f5a3a', '#744529'], c: ['#dba777', '#b98455'] };
export const ROOMS = {
  'changes-mind': { wall: '#f3c76a', wall2: '#e0ad48', skin: S.a, hair: '#241a1a', shirt: '#3f7fbf', moustache: true, room(R, t) { for (const y of [8, 20]) { R('#8a5a34', 2, y + 8, 18, 2); R('#8a5a34', 45, y + 8, 17, 2); ['#e5383b', '#4fa36c', '#f7f1de', '#d9762b'].forEach((c, i) => { R(c, 3 + i * 4, y + 2, 3, 6); R('#fff', 3 + i * 4, y + 1, 3, 1); R(['#f7f1de', '#e5383b', '#3f7fbf', '#4fa36c'][i], 46 + i * 4, y + 3, 3, 5); }); } R('#6d4527', 0, 45, 64, 7); R('#86592f', 0, 44, 64, 1); R('#cfd6d8', 49, 39, 10, 1); R('#55636a', 53, 40, 2, 4); } },
  'bad-line': { wall: '#5f86a8', wall2: '#4d7090', skin: S.b, hair: '#17131a', shirt: '#e2703a', room(R, t) { R('#bfe3ea', 3, 6, 58, 24); for (let i = 0; i < 5; i++) { const x = ((i * 17 - t * 26) % 78 + 78) % 78 - 8; R('#5b9a63', x, 18, 9, 7); R('#417a4b', x + 3, 25, 2, 5); } R('#8cc07a', 3, 26, 58, 4); for (const x of [3, 22, 41, 60]) R('#3a5872', x, 5, 2, 26); for (const y of [11, 17, 23]) R('#3a5872', 3, y, 58, 1); R('#2c465d', 0, 34, 64, 2); R('#7d2f3a', 0, 40, 64, 12); } },
  listening: { wall: '#9ccaa9', wall2: '#82b592', skin: S.c, hair: '#3a2a22', shirt: '#f4efe0', nod: true, glasses: true, room(R, t) { R('#6b4a2e', 5, 7, 12, 14); R('#f2d9a0', 7, 9, 8, 10); R('#e07a5f', 9, 12, 4, 4); R('#c0554d', 2, 32, 60, 20); R('#a7443e', 2, 32, 60, 3); R('#f7f1de', 48, 33, 6, 6); R('#9a5b2e', 49, 34, 4, 2); const s = Math.floor(t * 3) % 3; R('#ffffff', 50 + s % 2, 27 + s, 1, 2); } },
  'wrong-person': { wall: '#e79aa5', wall2: '#d37f8d', skin: S.a, hair: '#1d1518', shirt: '#0f8a83', woman: true, room(R, t) { R('#8a5a34', 6, 7, 13, 15); R('#cfe8ec', 8, 9, 9, 11); R('#8f5a3a', 11, 11, 3, 3); R('#3f7fbf', 10, 15, 5, 5); R('#4fa36c', 47, 24, 3, 9); R('#66bd80', 51, 21, 3, 12); R('#3f8f5b', 55, 26, 3, 7); R('#c5623d', 46, 33, 13, 9); R('#a84f2f', 46, 33, 13, 2); R('#8a5a34', 0, 42, 64, 10); } },
  'not-now': { wall: '#a9b7d6', wall2: '#90a0c4', skin: S.b, hair: '#1b1820', shirt: '#ffffff', tie: true, room(R, t) { R('#dfe8f5', 5, 6, 15, 17); R('#5d6f97', 12, 6, 1, 17); R('#ffffff', 47, 6, 11, 11); R('#33405e', 52, 8, 1, 4); R('#33405e', 52, 11, 3, 1); R('#5b4636', 0, 44, 64, 8); R('#2b2f3a', 44, 33, 16, 11); R(Math.floor(t * 2) % 2 ? '#8fd3ff' : '#79c4f5', 46, 35, 12, 7); for (let i = 0; i < 4; i++) R(['#f7f1de', '#ffd15c', '#f7f1de', '#ef8b8f'][i], 3 + i % 2, 41 - i * 2, 14, 2); } },
  pushes: { wall: '#b79be0', wall2: '#a085cc', skin: S.c, hair: '#d9d6d2', shirt: '#8c2f4b', moustache: true, glasses: true, point: true, room(R, t) { R('#f7f1de', 45, 6, 13, 16); R('#e5383b', 45, 6, 13, 4); for (let i = 0; i < 9; i++) R('#8d8794', 47 + i % 3 * 4, 12 + Math.floor(i / 3) * 3, 2, 1); R('#8a5a34', 5, 20, 14, 2); R('#ffd15c', 7, 13, 4, 7); R('#4fa36c', 13, 15, 4, 5); R('#5b3f73', 0, 43, 64, 9); } },
};

export function room(canvas, id, t = 0) {
  const k = ROOMS[id], g = canvas.getContext('2d'); canvas.width = 64; canvas.height = 52;
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  R(k.wall, 0, 0, 64, 52); for (let y = 0; y < 52; y += 4) for (let x = (y / 4 % 2) * 4; x < 64; x += 8) R(k.wall2, x, y, 1, 1);
  k.room(R, t);
  const talk = Math.sin(t * 9) > 0, d = k.nod ? (Math.sin(t * 2.4) > .3 ? 1 : 0) : (Math.sin(t * 1.4) > .8 ? 1 : 0), x = 23, y = 13 + d, [skin, dim] = k.skin;
  // Body, neck, head
  R(k.shirt, x - 5, 38, 28, 14); R(k.shirt, x - 3, 36, 24, 2); R('rgba(0,0,0,.14)', x + 18, 38, 5, 14); R(dim, x + 6, y + 20, 7, 5);
  if (k.woman) { R(k.hair, x - 2, y + 2, 5, 23); R(k.hair, x + 15, y + 2, 5, 23); R(k.hair, x, y - 1, 18, 4); R(k.hair, x + 2, y - 2, 14, 1); }
  R(skin, x + 1, y + 2, 16, 18); R(skin, x + 3, y + 20, 12, 1); R(dim, x + 15, y + 6, 2, 13); R(skin, x - 1, y + 9, 2, 4);
  // Hair
  if (k.woman) { R(k.hair, x + 1, y, 16, 4); R(k.hair, x + 1, y + 4, 3, 4); R(k.hair, x + 14, y + 4, 3, 3); R('#d3213d', x + 8, y + 6, 2, 2); R('#ffd15c', x, y + 14, 1, 2); R('#ffd15c', x + 1, 38, 15, 2); R('#0b6d68', x + 13, 38, 8, 14); }
  else { R(k.hair, x + 1, y - 1, 16, 5); R(k.hair, x + 3, y - 2, 12, 1); R(k.hair, x, y + 1, 2, 7); R(k.hair, x + 16, y + 1, 2, 7); if (id === 'bad-line') R(k.hair, x + 9, y - 4, 7, 3); }
  // Face
  const blink = t % 3.7 < .13; for (const e of [x + 4, x + 11]) { if (blink) R(dim, e, y + 11, 3, 1); else { R('#fff', e, y + 9, 3, 3); R('#1c1518', e + 1, y + 9, 2, 3); } R(k.hair === '#d9d6d2' ? '#b7b1ab' : '#241a1a', e, y + 7, 3, 1); }
  if (k.glasses) { const c = '#2b2430'; for (const e of [x + 3, x + 10]) { R(c, e, y + 8, 5, 1); R(c, e, y + 12, 5, 1); R(c, e, y + 8, 1, 5); R(c, e + 4, y + 8, 1, 5); } R(c, x + 8, y + 10, 2, 1); }
  R(dim, x + 8, y + 12, 2, 2);
  if (k.moustache) R(k.hair, x + 5, y + 14, 8, 2);
  R('#7a2f2f', x + 6, y + 16, 6, talk && !k.nod ? 2 : 1);
  if (k.tie) { R('#c93b4b', x + 8, 38, 3, 11); R('#d8dfee', x + 5, 37, 3, 2); R('#d8dfee', x + 11, 37, 3, 2); }
  // The phone, always at the same ear
  R(dim, x + 18, y + 13, 4, 6); R('#1b1b24', x + 17, y + 6, 3, 12); R('#5a6072', x + 17, y + 6, 1, 12); R(k.shirt, x + 18, y + 19, 5, 40 - y - 13);
  if (k.point) { const p = Math.sin(t * 5) > 0 ? 1 : 0; R(k.shirt, x - 10, 36 - p, 6, 8); R(skin, x - 10, 30 - p, 5, 6); R(skin, x - 9, 25 - p, 2, 6); }
}

export function robot(canvas, t = 0, sad = false) {
  const g = canvas.getContext('2d'); canvas.width = 28; canvas.height = 24;
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  R('#8fa3b8', 13, 1, 2, 4); R(sad ? '#ff3b3b' : '#ffb52e', 12, 0, 4, 3); R('#dfe8f1', 4, 5, 20, 16); R('#b9c8d8', 22, 6, 2, 15); R('#b9c8d8', 4, 19, 20, 2);
  R('#8fa3b8', 1, 10, 3, 6); R('#8fa3b8', 24, 10, 3, 6); R('#152238', 7, 8, 14, 10);
  const c = sad ? '#ff6b6b' : '#7fe3ff', blink = t % 4.1 < .14; for (const x of [9, 16]) R(c, x, blink ? 12 : 10, 3, blink ? 1 : 3);
  if (sad) { R(c, 11, 15, 6, 1); R(c, 10, 16, 1, 1); R(c, 17, 16, 1, 1); } else { R(c, 10, 14, 1, 1); R(c, 17, 14, 1, 1); R(c, 11, 15, 6, 1); }
}

// The credits, painted on a truck. The words are real text laid over the art. Returns how far the body has bounced.
export const TRUCK = { w: 100, h: 33 };
export function truck(canvas, t = 0, moving = false, night = false) {
  const g = canvas.getContext('2d'); canvas.width = TRUCK.w; canvas.height = TRUCK.h;
  const d = Math.sin(t * (moving ? 20 : 9)) > (moving ? .2 : .75) ? 1 : 0, sway = Math.round(Math.sin(t * 3) * (moving ? 1.4 : .7));
  const P = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); }, R = (c, x, y, w, h) => P(c, x, y + d, w, h);
  const flower = (x, y, c) => { R(c, x + 1, y, 3, 5); R(c, x, y + 1, 5, 3); R('#ffe15a', x + 2, y + 2, 1, 1); };
  for (let i = 0; i < 3; i++) { const u = (t * (moving ? 1.6 : .5) + i / 3) % 1, z = 1 + Math.round(u * 2); g.globalAlpha = .5 * (1 - u); P('#e9e4f2', 6 - u * 6, 25 - u * 6, z, z); } g.globalAlpha = 1;
  // The body: a slogan board on top, the name panel in a frame of painted diamonds
  R('#1b1b24', 9, 24, 86, 3); R('#b3261e', 8, 2, 62, 22); R('#ffc93c', 8, 1, 62, 7); R('#b3261e', 8, 8, 62, 1); R('#174a8c', 12, 10, 54, 12);
  for (let x = 9, i = 0; x < 69; x += 3, i++) { R(['#ffe15a', '#4fc27a', '#fff'][i % 3], x, 23, 2, 1); R(['#4fc27a', '#fff', '#ffe15a'][i % 3], x, 9, 2, 1); }
  for (let y = 11, i = 0; y < 22; y += 3, i++) { R(['#ffe15a', '#4fc27a'][i % 2], 9, y, 2, 2); R(['#4fc27a', '#ffe15a'][i % 2], 67, y, 2, 2); }
  for (const [x, leaf] of [[14, 20], [59, 56]]) { flower(x, 10, '#ff7a9c'); R('#4fc27a', leaf, 12, 2, 1); R('#4fc27a', leaf + (x < 30 ? 1 : -1), 11, 2, 1); }
  // The cab, with its crown, garland and driver
  R('#ffc93c', 72, 6, 20, 18); R('#ffc93c', 91, 15, 4, 9); R('#e2562b', 72, 16, 23, 3); R('#fff', 72, 19, 23, 1); R('#1f8a70', 72, 20, 23, 4);
  R('#b3261e', 71, 2, 24, 4); for (let x = 72, i = 0; x < 94; x += 3, i++) { R(['#ffe15a', '#4fc27a', '#fff'][i % 3], x, 3, 2, 2); R('#b3261e', x, 1, 1, 1); }
  R('#1d2f4d', 77, 8, 14, 8); R(night ? '#3c4f7a' : '#a8dbe6', 78, 9, 13, 6); R('#1d2f4d', 86, 8, 1, 8);
  R('#c98a5e', 80, 11, 4, 4); R('#1d1518', 79, 10, 5, 1); R('#1d1518', 79, 11, 1, 2); R('#1d1518', 82, 12, 1, 1); R('#1d1518', 82, 13, 3, 1); if (moving) { R('#c98a5e', 88, 11 + Math.floor(t * 8) % 2, 2, 3); }
  for (let x = 78, i = 0; x < 91; x += 2, i++) R(i % 2 ? '#ff8a1f' : '#ffd23c', x, 8 + (i % 3 === 1 ? 1 : 0), 2, 1);
  R('#b9860f', 76, 7, 1, 9); R('#a93d1c', 76, 16, 1, 3); R('#cfd6de', 78, 17, 3, 1); R('#fff3b0', 93, 17, 2, 3); R('#cfd6de', 90, 24, 7, 2);
  if (night) { g.globalAlpha = .35; R('#fff3b0', 95, 16, 5, 6); g.globalAlpha = 1; }
  // The fuel tank, then lemon and chillies for luck, then the wheels
  R('#aab6c4', 34, 25, 38, 7); R('#e6edf4', 34, 25, 38, 5); R('#fff', 35, 25, 36, 1); R('#7c8896', 33, 26, 1, 5); R('#7c8896', 72, 26, 1, 5);
  R('#1b1b24', 97, 25, 1, 2); P('#ffe15a', 96 + sway, 27 + d, 2, 2); P('#3fae5a', 96 + sway, 29 + d, 1, 3); P('#3fae5a', 98 + sway, 29 + d, 1, 2);
  for (const x of [13, 24, 77]) { P('#2b2b38', x + 2, 23, 5, 10); P('#2b2b38', x, 25, 9, 6); P('#2b2b38', x + 1, 24, 7, 8); P('#e5383b', x + 3, 26, 3, 4); P('#e5383b', x + 2, 27, 5, 2); P('#ffe15a', x + 4, 27, 1, 2); const k = moving ? Math.floor(t * 14) % 4 : 0; P('#8d93a3', x + [2, 6, 6, 2][k], [25, 25, 30, 30][k], 1, 1); }
  return d;
}

// Three people doing the naagin dance: two with their hands up as a hood, one down on the road being the snake.
export function dancers(canvas, t = 0) {
  const g = canvas.getContext('2d'); canvas.width = 66; canvas.height = 30;
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const stand = (x, skin, hair, shirt, legs, phase) => {
    const a = t * Math.PI * 2 + phase, hip = Math.sin(a) * 1.6, top = Math.sin(a - .9) * 3, y = Math.abs(Math.sin(a)) > .7 ? 1 : 0;
    R(legs, x + 1 + hip * .4, 21 + y, 3, 8 - y); R(legs, x + 6 + hip * .4, 21 + y, 3, 8 - y); R('#1b1b24', x, 28, 4, 2); R('#1b1b24', x + 6, 28, 4, 2);
    for (let i = 0; i < 8; i++) R(shirt, x + 1 + hip + (top - hip) * (1 - i / 8) * .7, 14 + i + y, 8, 1);
    R(skin, x + 2 + top, 7 + y, 6, 6); R('#1c1518', x + 3 + top, 9 + y, 1, 1); R('#1c1518', x + 6 + top, 9 + y, 1, 1); R('#fff', x + 4 + top, 11 + y, 2, 1);
    R(shirt, x - 1 + top, 10 + y, 2, 6); R(shirt, x + 9 + top, 10 + y, 2, 6); R(skin, x + top, 5 + y, 2, 5); R(skin, x + 8 + top, 5 + y, 2, 5); R(skin, x + 2 + top * 1.3, 2 + y, 2, 4); R(skin, x + 6 + top * 1.3, 2 + y, 2, 4); R(skin, x + 3 + top * 1.5, y, 4, 2); R(hair, x + 2 + top, 4 + y, 6, 4); R(hair, x + 3 + top, 3 + y, 4, 1);
  };
  stand(5, '#c98a5e', '#1d1518', '#e5383b', '#2c4a7c', 0); stand(50, '#8f5a3a', '#17131a', '#ffc93c', '#3a3a4a', 1.6);
  for (let i = 0; i < 22; i++) { const u = i / 21, lift = u > .7 ? (u - .7) * 26 : 0, y = 25 + Math.sin(t * Math.PI * 4 - i * .55) * 1.5 - lift; R(i < 9 ? '#5b3f73' : '#1f8a70', 20 + i, y, 1, 4); }
  const h = Math.sin(t * Math.PI * 4 - 12) * 1.5; R('#dba777', 41, 13 + h, 5, 5); R('#1c1518', 44, 15 + h, 1, 1); R('#dba777', 41, 8 + h, 2, 4); R('#dba777', 44, 8 + h, 2, 4); R('#dba777', 42, 6 + h, 3, 2); R('#241a1a', 40, 10 + h, 6, 4); R('#241a1a', 40, 13 + h, 1, 3); R('#1b1b24', 18, 26, 2, 3);
}

// 3 x 5 pixel digits, one row per number, read as bits.
const DIGITS = [[7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 7, 1, 7], [5, 5, 7, 1, 1], [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 1, 2, 2], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7]];
const START = .4, STEP = .42, TRAVEL = 2.6;
export const LINE_SECONDS = START + STEP * 9 + TRAVEL + .3;
export const arrived = (i, t) => t >= START + i * STEP + TRAVEL;

// A number crosses the phone wire, one digit at a time. The digit at `lost` falls off halfway.
const seat = document.createElement('canvas'), bot = document.createElement('canvas');
export function phoneLine(canvas, number, lost, t, css) {
  const s = canvas.clientWidth < 600 ? 2 : 4, W = Math.floor(canvas.clientWidth / s), H = 72, g = canvas.getContext('2d');
  canvas.width = W; canvas.height = H; canvas.style.height = `${H * s}px`;
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const x0 = 64, x1 = W - 34, mid = Math.round((x0 + x1) / 2), y0 = 30, floor = H - 4;
  const wire = x => { const u = x < mid ? (x - x0) / (mid - x0) : (x - mid) / (x1 - mid); return y0 + 4 * u * (1 - u) * 7; };
  R(css('--street'), 0, floor, W, 4);
  R(css('--dim'), mid - 1, y0 - 5, 3, floor - y0 + 5); R(css('--dim'), mid - 5, y0 - 2, 11, 2);
  for (let x = x0; x < x1 + 4; x++) R(css('--ink'), x, wire(Math.min(x, x1)), 1, 2);
  room(seat, 'bad-line', t && t < START + STEP * 9 ? t : 1); g.drawImage(seat, 0, floor - 52);
  R(css('--wall2'), W - 32, 42, 32, floor - 42); R(css('--wall'), W - 32, 42, 27, floor - 42); R(css('--trim'), W - 34, 40, 34, 3);
  robot(bot, t || 1); g.drawImage(bot, W - 31, 16);
  const tile = (d, x, y, bad) => { R(css(bad ? '--bad' : '--ink'), x, y, 7, 9); g.fillStyle = css(bad ? '--bad-ink' : '--page'); DIGITS[d].forEach((row, j) => { for (let k = 0; k < 3; k++) if (row >> (2 - k) & 1) g.fillRect(Math.round(x) + 2 + k, Math.round(y) + 2 + j, 1, 1); }); };
  [...number].forEach((d, i) => {
    const u = (t - START - i * STEP) / TRAVEL, drop = (u - .56) * TRAVEL; if (u < 0) return;
    if (i === lost && drop > 0) { const x = x0 + (x1 - x0 - 7) * .56 + Math.min(drop, .5) * 14; tile(d, x, Math.min(floor - 9, wire(x) - 9 + 90 * drop * drop), true); return; }
    if (u < 1) { const x = x0 + (x1 - x0 - 7) * u; tile(d, x, wire(x + 3) - 9); }
  });
}

export function phone(canvas, ok) {
  const g = canvas.getContext('2d'); canvas.width = 16; canvas.height = 24;
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, c = ok ? '#57dd9a' : '#ff6a66';
  R('#1b1b24', 1, 0, 14, 24); R('#1b1b24', 0, 1, 16, 22); R('#3a4256', 1, 1, 1, 22); R('#8fa3b8', 6, 2, 4, 1); R(c, 2, 4, 12, 15); R('#8fa3b8', 7, 20, 2, 2);
  for (const [x, y] of ok ? [[4, 11], [5, 12], [6, 13], [7, 12], [8, 11], [9, 10], [10, 9]] : [[5, 8], [6, 9], [7, 10], [8, 11], [9, 12], [9, 8], [8, 9], [7, 10], [6, 11], [5, 12]]) R('#10202a', x, y, 2, 2);
}
