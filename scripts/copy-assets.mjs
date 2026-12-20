import { cp, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const root = 'node_modules';
const target = 'public/ocr';
await mkdir(target, { recursive: true });
await cp(join(root, 'tesseract.js/dist/worker.min.js'), join(target, 'worker.min.js'));
const core = join(root, 'tesseract.js-core');
for (const name of await readdir(core)) {
  if (name.endsWith('-lstm.wasm.js') || name.endsWith('-lstm.wasm')) {
    await cp(join(core, name), join(target, name));
  }
}
await mkdir('public/pdf-assets', { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  await cp(join(root, 'pdfjs-dist', dir), join('public/pdf-assets', dir), { recursive: true });
}
for (const lang of ['kor', 'eng']) {
  const version = lang === 'kor' ? '4.0.0' : '4.0.0_best_int';
  await cp(join(root, `@tesseract.js-data/${lang}/${version}/${lang}.traineddata.gz`),
    join(target, `${lang}.traineddata.gz`));
}
await mkdir('public/licenses', { recursive: true });
for (const [source, name] of [
  ['pdfjs-dist/LICENSE', 'pdfjs.txt'],
  ['tesseract.js/LICENSE.md', 'tesseract-js.txt'],
  ['tesseract.js-core/LICENSE', 'tesseract-core.txt'],
]) await cp(join(root, source), join('public/licenses', name));
