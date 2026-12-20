import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { findTerms, findApproxTerms, pageCountFinding } from './checks.js';
import { matchReference } from './logo.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const asset = path => new URL(path, document.baseURI).href;

export async function openPdf(file) {
  if (file.size > 30 * 1024 * 1024) throw new Error('PDF 파일은 30MB 이하여야 합니다.');
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, isEvalSupported: false,
    cMapUrl: asset('pdf-assets/cmaps/'), cMapPacked: true,
    standardFontDataUrl: asset('pdf-assets/standard_fonts/'),
    wasmUrl: asset('pdf-assets/wasm/') });
  try {
    const pdf = await task.promise;
    pdf.release = () => task.destroy();
    return pdf;
  } catch (error) { await task.destroy(); throw error; }
}

export async function renderPage(pdf, number, scale = 1.5) {
  const page = await pdf.getPage(number);
  let viewport = page.getViewport({ scale });
  if (Math.max(viewport.width, viewport.height) > 2200) {
    viewport = page.getViewport({ scale: scale * 2200 / Math.max(viewport.width, viewport.height) });
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
  return canvas;
}

async function pageSegments(pdf, number) {
  const page = await pdf.getPage(number);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  return content.items.filter(item => typeof item.str === 'string' && item.str.trim()).map(item => {
    const tx = pdfjs.Util.transform(viewport.transform, item.transform);
    const height = Math.hypot(tx[2], tx[3]);
    return { text: item.str, box: {
      x: Math.max(0, tx[4] / viewport.width), y: Math.max(0, (tx[5] - height) / viewport.height),
      w: Math.min(1, item.width / viewport.width), h: Math.min(1, height / viewport.height)
    } };
  });
}

function regexCandidates(segments) {
  const patterns = [
    ['이메일 후보', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu],
    ['전화번호 후보', /(?:\+82[- ]?|0)(?:10|1[1-9]|2|[3-6][1-5])[- .]?\d{3,4}[- .]?\d{4}/gu],
  ];
  const hits = [];
  for (const segment of segments) for (const [label, pattern] of patterns) {
    for (const match of segment.text.matchAll(pattern)) hits.push({ label, value: match[0], boxes: [segment.box] });
  }
  return hits.slice(0, 100);
}

export async function makeOcr(languages = ['kor']) {
  const { createWorker } = await import('tesseract.js');
  const base = asset('ocr/');
  const worker = await createWorker(languages, 1, { workerPath: `${base}worker.min.js`,
    corePath: base, langPath: base, workerBlobURL: false, cacheMethod: 'none' });
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  return worker;
}

export function ocrSegments(data, canvas) {
  const words = (data.blocks || []).flatMap(block => (block.paragraphs || []).flatMap(paragraph =>
    (paragraph.lines || []).flatMap(line => line.words || [])));
  return words.filter(word => word.text?.trim() && word.bbox).map(word => ({ text: word.text,
    box: { x: word.bbox.x0 / canvas.width, y: word.bbox.y0 / canvas.height,
      w: (word.bbox.x1 - word.bbox.x0) / canvas.width,
      h: (word.bbox.y1 - word.bbox.y0) / canvas.height } }));
}

export async function scanPdf(pdf, options, onProgress = () => {}) {
  const issues = [], notes = [];
  const add = issue => issues.push({ id: issues.length + 1, ...issue });
  const { terms, pageRule, detectContacts, useOcr, reference } = options;
  const count = pageCountFinding(pdf.numPages, pageRule);
  if (count.exceeds) add({ type: '규격', title: '쪽수 한도 초과',
    detail: `계산 ${count.counted}쪽 / 설정 한도 ${pageRule.limit}쪽`, page: null, boxes: [] });
  if (pageRule.excluded.some(n => n > pdf.numPages)) notes.push('전체 쪽수 밖의 제외 쪽은 계산하지 않았습니다.');
  if (pdf.numPages > 120) notes.push('본문은 앞 120쪽까지만 검사했습니다. 나머지는 직접 확인해야 합니다.');
  if (useOcr && pdf.numPages > 20) notes.push('이미지 글자 검사는 앞 20쪽까지만 수행했습니다.');
  if (reference && pdf.numPages > 30) notes.push('로고 비교는 앞 30쪽까지만 수행했습니다.');
  try {
    const meta = await pdf.getMetadata();
    const fields = Object.entries(meta.info || {}).filter(([key]) => !['IsAcroFormPresent','IsXFAPresent'].includes(key));
    if (meta.metadata) fields.push(['XMP', JSON.stringify(meta.metadata.getAll())]);
    for (const [key, value] of fields) {
      for (const hit of findTerms([{ text: String(value) }], terms)) {
        add({ type: '문서 속성', title: `${key}에서 검색어 발견`, detail: hit.term, page: null, boxes: [] });
      }
    }
  } catch { notes.push('문서 속성을 읽지 못했습니다.'); }
  try {
    const attachments = await pdf.getAttachments();
    if (attachments && Object.keys(attachments).length) {
      add({ type: '첨부', title: '내장 첨부파일 확인', detail: Object.keys(attachments).join(', '), page: null, boxes: [] });
      notes.push('내장 첨부파일 내용은 검사하지 않습니다.');
    }
  } catch { notes.push('내장 첨부파일 정보를 읽지 못했습니다.'); }
  let worker;
  try {
    if (useOcr) {
      onProgress(0, pdf.numPages, '이미지 글자 검사 준비 중');
      try { worker = await makeOcr(); }
      catch { notes.push('이미지 글자 검사기를 시작하지 못했습니다. 이미지 속 글자는 직접 확인하세요.'); }
    }
    for (let number = 1; number <= Math.min(120, pdf.numPages); number++) {
      onProgress(number, pdf.numPages, `${number}쪽 검사 중`);
      let segments;
      try { segments = await pageSegments(pdf, number); }
      catch { notes.push(`${number}쪽 본문을 읽지 못했습니다.`); continue; }
      const addTextHits = (list, type) => {
        for (const hit of findTerms(list, terms)) add({ type, title: '금지어 후보 발견',
          detail: hit.term, page: number, boxes: hit.boxes });
        if (detectContacts) for (const hit of regexCandidates(list)) add({ type, title: hit.label,
          detail: hit.value, page: number, boxes: hit.boxes });
      };
      addTextHits(segments, '본문');
      if (!segments.length && !(worker && number <= 20)) notes.push(`${number}쪽은 텍스트가 없어 이미지 글자를 확인해야 합니다.`);
      try {
        const page = await pdf.getPage(number);
        for (const annotation of await page.getAnnotations()) {
          const content = [annotation.url, annotation.unsafeUrl, annotation.contents, annotation.title].filter(Boolean).join(' ');
          for (const hit of findTerms([{ text: content }], terms)) add({ type: '주석·링크',
            title: '주석 또는 링크의 금지어 후보', detail: hit.term, page: number, boxes: [] });
        }
      } catch { notes.push(`${number}쪽 주석을 확인하지 못했습니다.`); }
      if ((worker && number <= 20) || (reference && number <= 30)) {
        try {
          const canvas = await renderPage(pdf, number, 1.8);
          if (worker && number <= 20) {
            const { data } = await worker.recognize(canvas, {}, { blocks: true });
            const recognized = ocrSegments(data, canvas);
            // OCR is useful for scanned pages and embedded image text. Avoid duplicate text hits.
            for (const hit of findTerms(recognized, terms)) {
              if (!findTerms(segments, [hit.term]).length) add({ type: '이미지 글자', title: '금지어 후보 발견',
                detail: hit.term, page: number, boxes: hit.boxes });
            }
            for (const hit of findApproxTerms(recognized, terms)) {
              if (!findTerms(segments, [hit.term]).length) add({ type: '이미지 글자', title: '금지어 유사 후보',
                detail: hit.term, page: number, boxes: hit.boxes });
            }
          }
          if (reference && number <= 30) {
            const match = matchReference(canvas, reference);
            if (match && match.score >= .95) add({ type: '로고 비교', title: '기준 이미지와 유사한 영역',
              detail: `유사도 ${(match.score * 100).toFixed(1)}%`, page: number, boxes: [match.box] });
          }
        } catch { notes.push(`${number}쪽 이미지 검사를 완료하지 못했습니다.`); }
      }
    }
  } finally { if (worker) await worker.terminate(); }
  return { issues, notes: [...new Set(notes)], counted: count.counted, totalPages: pdf.numPages };
}
