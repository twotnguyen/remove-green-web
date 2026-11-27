let worker;
let workerBroken = false;
const pending = new Map();
let nextJobId = 1;

function getWorker() {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('worker.js', document.baseURI).href);
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      if (!job) return;
      pending.delete(data.id);
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      workerBroken = true;
      for (const job of pending.values()) {
        job.resolve(removeGreen(new Uint8ClampedArray(job.buffer), job.width, job.height));
      }
      pending.clear();
    };
    worker.postMessage({ type: 'init', greenUrl: new URL('green.js', document.baseURI).href });
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

function runRemoval(width, height, buffer) {
  const w = getWorker();
  if (!w) return Promise.resolve(removeGreen(new Uint8ClampedArray(buffer), width, height));
  return new Promise((resolve, reject) => {
    const id = nextJobId++;
    pending.set(id, { resolve, reject, width, height, buffer });
    w.postMessage({ id, width, height, buffer });
  });
}

const els = {
  files: document.getElementById('files'),
  drop: document.querySelector('.drop'),
  status: document.getElementById('status'),
  results: document.getElementById('results'),
  skipped: document.getElementById('skipped'),
  downloadAll: document.getElementById('download-all'),
};

let outputs = [];
let skippedNames = [];


const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Minimal ZIP writer (stored, no compression): PNGs are already compressed.
function makeZip(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const fileName = encoder.encode(name);
    const crc = crc32(bytes);

    const local = new Uint8Array(30 + fileName.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, bytes.length, true);
    lv.setUint32(22, bytes.length, true);
    lv.setUint16(26, fileName.length, true);
    local.set(fileName, 30);
    parts.push(local, bytes);

    const dir = new Uint8Array(46 + fileName.length);
    const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0x0800, true);
    dv.setUint32(16, crc, true);
    dv.setUint32(20, bytes.length, true);
    dv.setUint32(24, bytes.length, true);
    dv.setUint16(28, fileName.length, true);
    dv.setUint32(42, offset, true);
    dir.set(fileName, 46);
    central.push(dir);
    offset += local.length + bytes.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

function render() {
  els.results.replaceChildren();
  for (const item of outputs) {
    const card = document.createElement('div');
    card.className = 'card';

    const preview = document.createElement('div');
    preview.className = 'preview';
    const img = document.createElement('img');
    img.src = item.url;
    img.alt = `${item.name} xem trước`;
    preview.append(img);

    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = item.name;

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${item.width}×${item.height} · ${item.removed.toLocaleString()} px trong suốt · ${item.deSpilled.toLocaleString()} px giảm spill`;

    const link = document.createElement('a');
    link.href = item.url;
    link.download = item.name;
    link.textContent = 'Tải ảnh';

    card.append(preview, name, meta, link);
    els.results.append(card);
  }

  els.downloadAll.disabled = !outputs.length;
  els.skipped.hidden = !skippedNames.length;
  els.skipped.textContent = skippedNames.length
    ? `Bỏ qua (không có vùng nền xanh): ${skippedNames.join(', ')}`
    : '';
}

async function processFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error(`Không đọc được ${file.name}`));
      img.src = url;
    });

    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, width, height);
    const result = await runRemoval(width, height, imageData.data.buffer);
    if (result.reason) {
      skippedNames.push(`${file.name} (${result.reason})`);
      return;
    }

    ctx.putImageData(new ImageData(new Uint8ClampedArray(result.pixels), width, height), 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = canvas.height = 0;

    outputs.push({
      name: `${file.name.replace(/\.[^.]+$/, '')}-transparent.png`,
      blob,
      url: URL.createObjectURL(blob),
      width,
      height,
      removed: result.removed,
      deSpilled: result.deSpilled,
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function handleFiles(fileList) {
  const files = [...fileList];
  if (!files.length) {
    els.status.textContent = 'Chọn ít nhất một file ảnh.';
    return;
  }

  outputs = [];
  skippedNames = [];
  els.results.replaceChildren();
  els.downloadAll.disabled = true;

  for (let i = 0; i < files.length; i++) {
    els.status.textContent = `Đang xử lý ${i + 1}/${files.length}: ${files[i].name}`;
    render();
    try {
      await processFile(files[i]);
    } catch (error) {
      skippedNames.push(`${files[i].name} (${error.message})`);
    }
  }
  els.status.textContent = `Xong ${files.length} ảnh · ${outputs.length} kết quả · ${skippedNames.length} bỏ qua.`;
  render();
}

els.files.addEventListener('change', (event) => handleFiles(event.target.files));

let dragDepth = 0;
const hasFiles = (event) => event.dataTransfer && [...event.dataTransfer.types].includes('Files');

document.addEventListener('dragenter', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth++;
  document.body.classList.add('dragging');
});

document.addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});

document.addEventListener('dragleave', (event) => {
  if (!hasFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove('dragging');
});

document.addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  if (event.dataTransfer.files.length) handleFiles(event.dataTransfer.files);
});

els.downloadAll.addEventListener('click', async () => {
  const files = await Promise.all(outputs.map(async (item, index) => ({
    name: `${String(index + 1).padStart(2, '0')}-${item.name}`,
    bytes: new Uint8Array(await item.blob.arrayBuffer()),
  })));
  const url = URL.createObjectURL(makeZip(files));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'transparent-frames.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
