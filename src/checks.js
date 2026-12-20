export function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s/gu, '');
}

export function parseTerms(value) {
  const terms = [...new Set(value.split(/[\n,;]+/u).map(x => x.trim()).filter(Boolean))];
  if (terms.some(x => normalize(x).length < 2 || normalize(x).length > 80) || terms.length > 100) {
    throw new Error('검색어는 2~80자, 최대 100개까지 입력해 주세요.');
  }
  return terms;
}

export function parsePageRule(maxPages, excluded) {
  const limit = maxPages.trim() === '' ? null : Number(maxPages);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 10000)) {
    throw new Error('쪽수 한도는 1~10,000 사이의 정수로 입력해 주세요.');
  }
  const pages = excluded.trim() ? excluded.split(/[,\s]+/u).filter(Boolean).map(Number) : [];
  if (pages.some(n => !Number.isInteger(n) || n < 1)) throw new Error('제외 쪽은 1 이상의 숫자로 입력해 주세요.');
  return { limit, excluded: [...new Set(pages)] };
}

// Boxes use page-relative coordinates in the range 0..1.
export function findTerms(segments, terms, { sameLine = true } = {}) {
  let haystack = '';
  const owners = [];
  segments.forEach((segment, index) => {
    const part = normalize(segment.text);
    haystack += part;
    for (let i = 0; i < part.length; i++) owners.push(index);
  });
  const hits = [];
  for (const term of terms) {
    const needle = normalize(term);
    if (!needle) continue;
    let position = 0;
    while ((position = haystack.indexOf(needle, position)) !== -1 && hits.length < 200) {
      const indexes = [...new Set(owners.slice(position, position + needle.length))];
      const boxes = indexes.map(i => segments[i].box).filter(Boolean);
      const ys = boxes.map(b => b.y + b.h / 2);
      if (!sameLine || ys.length < 2 || Math.max(...ys) - Math.min(...ys) < 0.045) {
        hits.push({ term, boxes });
      }
      position += Math.max(1, needle.length);
    }
  }
  return hits;
}

export function pageCountFinding(total, rule) {
  const excluded = rule.excluded.filter(n => n <= total);
  const counted = total - excluded.length;
  return { counted, exceeds: rule.limit !== null && counted > rule.limit };
}

function withinOneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// OCR can split Hangul syllables or misread one character. Return a review lead.
export function findApproxTerms(segments, terms) {
  let text = ''; const owners = [];
  segments.forEach((segment, index) => {
    const part = normalize(segment.text); text += part;
    for (let i = 0; i < part.length; i++) owners.push(index);
  });
  if (text.length > 50000) return [];
  const hits = [];
  for (const term of terms) {
    const needle = normalize(term);
    if (needle.length < 5 || needle.length > 30 || text.includes(needle)) continue;
    search: for (let start = 0; start < text.length; start++) {
      for (const length of [needle.length, needle.length - 1, needle.length + 1]) {
        if (start + length > text.length) continue;
        const candidate = text.slice(start, start + length);
        if (!withinOneEdit(needle, candidate)) continue;
        const boxes = [...new Set(owners.slice(start, start + length))].map(i => segments[i].box).filter(Boolean);
        const ys = boxes.map(b => b.y + b.h / 2);
        if (ys.length > 1 && Math.max(...ys) - Math.min(...ys) >= .045) continue;
        hits.push({ term, boxes }); break search;
      }
    }
  }
  return hits;
}
