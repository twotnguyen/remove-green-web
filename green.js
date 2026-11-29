// Port of ../remove_green.py, used by the worker and as a fallback.
const RED_MAX = 120;
const GREEN_MIN = 150;
const BLUE_MAX = 120;
const MIN_GREEN_RATIO = 0.01;

// Separable sliding-OR dilation of a binary mask.
function dilate(src, w, h, radius) {
  const n = w * h;
  const horizontal = new Uint8Array(n);
  const out = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let count = 0;
    for (let k = 0; k <= Math.min(radius, w - 1); k++) count += src[row + k] ? 1 : 0;
    for (let x = 0; x < w; x++) {
      horizontal[row + x] = count ? 255 : 0;
      if (x - radius >= 0) count -= src[row + x - radius] ? 1 : 0;
      if (x + radius + 1 < w) count += src[row + x + radius + 1] ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let k = 0; k <= Math.min(radius, h - 1); k++) count += horizontal[k * w + x] ? 1 : 0;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = count ? 255 : 0;
      if (y - radius >= 0) count -= horizontal[(y - radius) * w + x] ? 1 : 0;
      if (y + radius + 1 < h) count += horizontal[(y + radius + 1) * w + x] ? 1 : 0;
    }
  }
  return out;
}

function removeGreen(pixels, w, h) {
  const n = w * h;
  const r = new Uint8Array(n);
  const g = new Uint8Array(n);
  const b = new Uint8Array(n);
  const mask = new Uint8Array(n);
  const seed = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const red = pixels[p], green = pixels[p + 1], blue = pixels[p + 2];
    r[i] = red;
    g[i] = green;
    b[i] = blue;
    if (red < RED_MAX && green > GREEN_MIN && blue < BLUE_MAX) mask[i] = 1;
    // Dense green artwork is not chroma; thin spill around pink art is.
    if (red >= 120 && red <= 235 && green < 235 && green - Math.max(red, blue) > 35) seed[i] = 255;
  }

  const core = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      if (!seed[i]) continue;
      if (seed[i - 1] && seed[i + 1] && seed[i - w] && seed[i + w] &&
          seed[i - w - 1] && seed[i - w + 1] && seed[i + w - 1] && seed[i + w + 1]) {
        core[i] = 255;
      }
    }
  }
  const guard = dilate(core, w, h, 7);
  for (let i = 0; i < n; i++) if (r[i] < 25) guard[i] = 0;
  const guardHalo = dilate(guard, w, h, 2);
  for (let i = 0; i < n; i++) if (r[i] < 25 || g[i] >= 235) guardHalo[i] = 0;

  let removed = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (!mask[i] || guardHalo[i]) {
        mask[i] = 0;
        continue;
      }
      removed++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (!removed) return { reason: 'no green' };
  if (removed < n * MIN_GREEN_RATIO) return { reason: `green specks: ${removed.toLocaleString()} px` };

  // Green only within 3px of removed green for pale artwork; dark artwork anywhere.
  const expanded = dilate(mask, w, h, 3);
  const ring = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (expanded[i] && !mask[i]) ring[i] = 1;

  const spill = new Uint8Array(n);
  const ax0 = Math.max(0, x0 - 2), ay0 = Math.max(0, y0 - 2);
  const ax1 = Math.min(w - 1, x1 + 3), ay1 = Math.min(h - 1, y1 + 3);
  for (let y = ay0; y <= ay1; y++) {
    for (let x = ax0, i = y * w + ax0; x <= ax1; x++, i++) {
      if (mask[i] || guardHalo[i]) continue;
      const green = g[i];
      const neutral = Math.max(r[i], b[i]);
      if (green <= neutral) continue;
      if (!((green > 200 && ring[i] && r[i] - b[i] > 35) ||
            (r[i] < RED_MAX && b[i] < BLUE_MAX))) continue;
      g[i] = neutral;
      spill[i] = 1;
    }
  }

  // Olive edges; repeat as one pixel changes its neighbours.
  for (let pass = 0; pass < 5; pass++) {
    const mid = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const green = g[i];
        if (green <= Math.max(r[i], b[i])) continue;
        if (green - r[i] < 8 || r[i] - b[i] <= 35 || green > 200) continue;
        if (!ring[i] && !(r[i] < RED_MAX && b[i] < BLUE_MAX)) continue;
        if (guardHalo[i]) continue;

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
      g[i] = b[i] > 80 ? Math.min(r[i], b[i]) : Math.max(r[i], b[i]);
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
