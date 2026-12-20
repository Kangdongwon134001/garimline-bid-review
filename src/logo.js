// Local, coarse template matching. A high score is a review candidate, never proof.
function grayscale(canvas, width) {
  const height = Math.max(1, Math.round(canvas.height * width / canvas.width));
  const small = document.createElement('canvas');
  small.width = width; small.height = height;
  const context = small.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff'; context.fillRect(0, 0, width, height);
  context.drawImage(canvas, 0, 0, width, height);
  const data = context.getImageData(0, 0, width, height).data;
  const pixels = new Float32Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = data[i * 4] * .299 + data[i * 4 + 1] * .587 + data[i * 4 + 2] * .114;
  }
  // Smooth small rasterization differences before comparing resized logos.
  const blurred = new Float32Array(pixels.length);
  const radius = 2;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0, n = 0;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < width && yy >= 0 && yy < height) { sum += pixels[yy * width + xx]; n++; }
    }
    blurred[y * width + x] = sum / n;
  }
  return { width, height, pixels: blurred };
}

export async function loadReference(file) {
  if (!file.type.startsWith('image/')) throw new Error('로고 기준 이미지는 PNG 또는 JPEG를 선택해 주세요.');
  if (file.size > 5 * 1024 * 1024) throw new Error('기준 이미지는 5MB 이하여야 합니다.');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(bitmap.width, 600);
  canvas.height = Math.max(1, Math.round(bitmap.height * canvas.width / bitmap.width));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export function matchReference(page, reference) {
  const image = grayscale(page, 240);
  let best = null;
  for (const fraction of [.06, .09, .13, .18, .25, .30, .33, .35, .355, .36, .38, .42, .50, .60]) {
    const width = Math.max(8, Math.round(image.width * fraction));
    const height = Math.max(3, Math.round(width * reference.height / reference.width));
    if (height >= image.height || width >= image.width) continue;
    const templateCanvas = document.createElement('canvas');
    templateCanvas.width = width; templateCanvas.height = height;
    const context = templateCanvas.getContext('2d');
    context.drawImage(reference, 0, 0, width, height);
    const template = grayscale(templateCanvas, width).pixels;
    const step = Math.max(1, Math.floor(Math.min(width, height) / 6));
    const samples = [];
    for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
      samples.push([x, y, template[y * width + x]]);
    }
    const mean = samples.reduce((s, p) => s + p[2], 0) / samples.length;
    const energy = samples.reduce((s, p) => s + (p[2] - mean) ** 2, 0);
    if (energy / samples.length < 100) continue;
    const scoreAt = (x, y) => {
        let sum = 0, square = 0, cross = 0;
        for (const [sx, sy, v] of samples) {
          const p = image.pixels[(y + sy) * image.width + x + sx];
          sum += p; square += p * p; cross += (v - mean) * p;
        }
        const variance = square - sum * sum / samples.length;
        return variance > 0 ? cross / Math.sqrt(energy * variance) : 0;
    };
    const stride = 3, candidates = [];
    for (let y = 0; y <= image.height - height; y += stride) {
      for (let x = 0; x <= image.width - width; x += stride) {
        const score = scoreAt(x, y);
        if (candidates.length < 3 || score > candidates[2].score) {
          candidates.push({ x, y, score });
          candidates.sort((a, b) => b.score - a.score);
          const separated = [];
          for (const c of candidates) if (separated.every(s => Math.abs(s.x-c.x) + Math.abs(s.y-c.y) > 6)) separated.push(c);
          candidates.splice(0, candidates.length, ...separated.slice(0, 3));
        }
      }
    }
    for (const candidate of candidates) for (let y = Math.max(0, candidate.y-stride); y <= Math.min(image.height-height, candidate.y+stride); y++) {
      for (let x = Math.max(0, candidate.x-stride); x <= Math.min(image.width-width, candidate.x+stride); x++) {
        const score = scoreAt(x, y);
        if (!best || score > best.score) best = { score, box: { x: x / image.width,
          y: y / image.height, w: width / image.width, h: height / image.height } };
      }
    }
  }
  return best;
}
