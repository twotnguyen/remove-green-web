// Port of ../remove_green.py, used by the worker and as a fallback.
const RED_MAX = 120;
const GREEN_MIN = 150;
const BLUE_MAX = 120;
const MIN_GREEN_RATIO = 0.01;

function removeGreen(pixels, w, h) {
  const n = w * h;
  const r = new Uint8Array(n);
  const g = new Uint8Array(n);
  const b = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    r[i] = pixels[p];
    g[i] = pixels[p + 1];
    b[i] = pixels[p + 2];
  }

  const mask = new Uint8Array(n);
  let removed = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (r[i] < RED_MAX && g[i] > GREEN_MIN && b[i] < BLUE_MAX) {
        mask[i] = 1;
        removed++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (!removed) return { reason: 'no green' };
  if (removed < n * MIN_GREEN_RATIO) return { reason: `green specks: ${removed.toLocaleString()} px` };

  // First pass: fringe inside the photo rectangle, never on frame backgrounds.
  const spill = new Uint8Array(n);
  const ax0 = Math.max(0, x0 - 2), ay0 = Math.max(0, y0 - 2);
  const ax1 = Math.min(w - 1, x1 + 2), ay1 = Math.min(h - 1, y1 + 2);
  for (let y = ay0; y <= ay1; y++) {
    for (let x = ax0, i = y * w + ax0; x <= ax1; x++, i++) {
      if (mask[i]) continue;
      const green = g[i];
      const neutral = Math.max(r[i], b[i]);
      if (green <= neutral) continue;
      if (!(green > 200 || (r[i] < RED_MAX && b[i] < BLUE_MAX))) continue;
      g[i] = neutral;
      spill[i] = 1;
    }
  }

  // Olive edges on decorations: repeat because one changed pixel creates a new edge.
  for (let pass = 0; pass < 5; pass++) {
    const mid = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const green = g[i];
        if (green <= Math.max(r[i], b[i])) continue;
        if (green - r[i] < 8 || r[i] - b[i] <= 35 || green > 200) continue;

        const left = i - 1, right = i + 1, up = i - w, down = i + w;
        let edge = Math.abs(r[i] - r[left]);
        edge = Math.max(edge, Math.abs(g[i] - g[left]), Math.abs(b[i] - b[left]),
          Math.abs(r[i] - r[right]), Math.abs(g[i] - g[right]), Math.abs(b[i] - b[right]),
          Math.abs(r[i] - r[up]), Math.abs(g[i] - g[up]), Math.abs(b[i] - b[up]),
          Math.abs(r[i] - r[down]), Math.abs(g[i] - g[down]), Math.abs(b[i] - b[down]));
        if (edge > 100) mid.push(i);
      }
    }
    if (!mid.length) break;
    for (const i of mid) {
      g[i] = Math.max(r[i], b[i]);
      spill[i] = 1;
    }
  }

  const out = new Uint8ClampedArray(n * 4);
  let deSpilled = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[p] = r[i];
    out[p + 1] = g[i];
    out[p + 2] = b[i];
    out[p + 3] = mask[i] ? 0 : 255;
    if (spill[i]) deSpilled++;
  }
  return { pixels: out.buffer, removed, deSpilled };
}
