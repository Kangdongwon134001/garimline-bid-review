import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseTerms, parsePageRule, findTerms, findApproxTerms, pageCountFinding } from '../src/checks.js';

test('normalizes spacing and Unicode width', () => {
  assert.equal(normalize(' ＡＢＣ  회사 '), 'abc회사');
  assert.deepEqual(parseTerms('회사명,회사명\n김담당'), ['회사명', '김담당']);
  assert.throws(() => parseTerms('가'));
});
test('OCR flags a one-character misread as a candidate', () => {
  assert.equal(findApproxTerms([{ text: '해 솔 테 스 트 윙 스' }], ['해솔테스트웍스']).length, 1);
  assert.equal(findApproxTerms([{ text: '해솔테스트웍스' }], ['해솔테스트웍스']).length, 0);
  assert.equal(findApproxTerms([{ text: '다른조직' }], ['해솔테스트웍스']).length, 0);
});
test('finds a name across PDF text spans on the same line', () => {
  const segments = [
    { text: '해솔', box: { x: .1, y: .2, w: .1, h: .02 } },
    { text: ' 테스트웍스', box: { x: .2, y: .2, w: .2, h: .02 } },
  ];
  assert.equal(findTerms(segments, ['해솔테스트웍스'])[0].boxes.length, 2);
  segments[1].box.y = .6;
  assert.equal(findTerms(segments, ['해솔테스트웍스']).length, 0);
});
test('counts exclusions once and validates input', () => {
  const rule = parsePageRule('2', '1,1,8');
  assert.deepEqual(pageCountFinding(3, rule), { counted: 2, exceeds: false });
  assert.equal(pageCountFinding(4, rule).exceeds, true);
  assert.throws(() => parsePageRule('0', ''));
  assert.throws(() => parsePageRule('', 'abc'));
});
