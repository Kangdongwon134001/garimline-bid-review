import { openPdf, renderPage, scanPdf } from './pdf.js';
import { parseTerms, parsePageRule } from './checks.js';
import { loadReference } from './logo.js';

const $ = id => document.getElementById(id);
const state = { pdf: null, file: null, result: null, options: null, reference: null,
  draftReference: null, page: 1, selected: null, reviewed: new Set(), filter: 'all', busy: false,
  sample: false, renderId: 0 };
const blankOptions = () => ({ terms: [], pageRule: { limit: null, excluded: [] },
  detectContacts: true, useOcr: false, reference: null });

function status(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}
function busy(value) {
  state.busy = value;
  for (const id of ['open-button', 'demo-button', 'settings-button', 'prev', 'next']) $(id).disabled = value;
  $('export-button').disabled = value || !state.result;
  if (!value) updatePager();
}
function updatePager() {
  const total = state.pdf?.numPages || 0;
  $('page-number').textContent = `${total ? state.page : 0} / ${total}`;
  $('prev').disabled = state.busy || !total || state.page <= 1;
  $('next').disabled = state.busy || !total || state.page >= total;
}
async function showPage(number = state.page) {
  if (!state.pdf) return;
  state.page = Math.max(1, Math.min(number, state.pdf.numPages));
  updatePager();
  const id = ++state.renderId;
  try {
    const canvas = await renderPage(state.pdf, state.page);
    if (id !== state.renderId) return;
    $('canvas-host').replaceChildren(canvas);
    $('paper-area').scrollTop = 0;
    drawHighlights();
  } catch {
    if (id === state.renderId) status('이 쪽을 표시하지 못했습니다. 다른 쪽을 확인해 주세요.');
  }
}
function drawHighlights() {
  const layer = $('highlights');
  layer.replaceChildren();
  for (const issue of state.result?.issues || []) {
    if (issue.page !== state.page) continue;
    for (const box of issue.boxes || []) {
      const mark = document.createElement('span');
      mark.className = 'highlight' + (issue.id === state.selected ? ' selected' : '');
      Object.assign(mark.style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`,
        width: `${box.w * 100}%`, height: `${box.h * 100}%` });
      layer.append(mark);
    }
  }
}
function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}
function renderResults() {
  const result = state.result;
  const issues = result?.issues || [];
  $('issue-count').textContent = `${issues.length}건`;
  $('summary').textContent = result
    ? `${issues.length}건의 검토 후보가 있습니다. 확인 기록 ${state.reviewed.size}건.`
    : '검수 설정을 확인한 뒤 검수를 실행하세요.';
  $('issues').replaceChildren();
  const visible = issues.filter(issue => state.filter === 'all' ||
    (state.filter === 'reviewed' ? state.reviewed.has(issue.id) : !state.reviewed.has(issue.id)));
  if (!visible.length) $('issues').append(element('p', 'empty', result
    ? '표시할 항목이 없습니다. 검사 범위와 공고 원문을 함께 확인하세요.' : '검수 결과가 여기에 표시됩니다.'));
  for (const issue of visible) {
    const row = element('div', 'issue');
    const select = element('button', 'issue-select' + (state.selected === issue.id ? ' selected' : ''));
    select.type = 'button';
    select.append(element('span', 'issue-kind', `${issue.type}${issue.page ? ` / ${issue.page}쪽` : ' / 문서 전체'}`),
      element('span', 'issue-title', issue.title), element('span', 'issue-detail', issue.detail));
    select.addEventListener('click', async () => {
      state.selected = issue.id;
      if (issue.page) await showPage(issue.page); else drawHighlights();
      renderResults();
    });
    const toggle = element('button', 'review-toggle', state.reviewed.has(issue.id) ? '확인 기록 취소' : '확인함으로 기록');
    toggle.type = 'button';
    toggle.addEventListener('click', () => {
      if (state.reviewed.has(issue.id)) state.reviewed.delete(issue.id); else state.reviewed.add(issue.id);
      renderResults();
    });
    row.append(select, toggle); $('issues').append(row);
  }
  const notes = result?.notes || [];
  $('notes').replaceChildren(); $('notes').hidden = !notes.length;
  if (notes.length) {
    $('notes').append(element('strong', '', '직접 확인할 범위'));
    const list = element('ul');
    for (const note of notes) list.append(element('li', '', note));
    $('notes').append(list);
  }
  $('export-button').disabled = state.busy || !result;
  drawHighlights();
}
async function loadDocument(file, sample = false) {
  busy(true); status('PDF를 여는 중입니다.');
  try {
    const pdf = await openPdf(file);
    const previous = state.pdf;
    state.pdf = pdf; state.file = file; state.sample = sample;
    state.result = null; state.reviewed.clear(); state.selected = null; state.page = 1;
    state.options = blankOptions(); state.reference = null; state.filter = 'all';
    if (previous) await previous.release();
    $('file-name').textContent = file.name;
    $('file-meta').textContent = `${sample ? '가상 체험 문서 / ' : ''}${pdf.numPages}쪽 / ${(file.size / 1024).toFixed(0)}KB`;
    updateFilters(); renderResults(); await showPage(1);
    status('');
  } finally { busy(false); }
}
async function loadDemo() {
  if (state.busy) return;
  try {
    const [pdfResponse, imageResponse] = await Promise.all([
      fetch(new URL('demo/sample-evaluation.pdf', document.baseURI)),
      fetch(new URL('demo/reference-logo.png', document.baseURI))]);
    if (!pdfResponse.ok || !imageResponse.ok) throw new Error('체험 문서를 불러오지 못했습니다.');
    const file = new File([await pdfResponse.blob()], '가상_입찰평가본.pdf', { type: 'application/pdf' });
    const reference = await loadReference(new File([await imageResponse.blob()], '가상_로고.png', { type: 'image/png' }));
    await loadDocument(file, true);
    state.reference = reference;
    state.options = { terms: ['해솔테스트웍스', '윤샘플'], pageRule: { limit: 2, excluded: [] },
      detectContacts: true, useOcr: false, reference };
    await runScan();
  } catch (error) { busy(false); status(error.message || '체험 문서를 열지 못했습니다.'); }
}
async function runScan() {
  if (!state.pdf) return;
  busy(true); status('검수를 시작합니다.');
  state.result = null; state.selected = null; state.reviewed.clear(); renderResults();
  try {
    const result = await scanPdf(state.pdf, state.options, (n, total, message) => {
      status(`${message} (${n}/${total})`);
    });
    state.result = result;
    const first = result.issues.find(x => x.page) || result.issues[0];
    state.selected = first?.id || null;
    state.filter = 'all'; updateFilters(); renderResults();
    await showPage(first?.page || 1); status('');
  } catch (error) { status(`검수를 완료하지 못했습니다. ${error.message || ''}`); }
  finally { busy(false); }
}
function updateFilters() {
  document.querySelectorAll('[data-filter]').forEach(button => {
    const active = button.dataset.filter === state.filter;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  });
}
function openSettings() {
  if (!state.pdf) { $('file-input').click(); return; }
  const options = state.options || blankOptions();
  $('terms').value = options.terms.join('\n');
  $('limit').value = options.pageRule.limit ?? '';
  $('exclude').value = options.pageRule.excluded.join(', ');
  $('contacts').checked = options.detectContacts;
  $('ocr').checked = options.useOcr;
  $('logo-input').value = '';
  state.draftReference = state.reference;
  updateLogoStatus(); $('form-error').hidden = true;
  $('settings-dialog').showModal();
}
function updateLogoStatus() {
  $('logo-status').textContent = state.draftReference
    ? '기준 이미지가 설정되었습니다. 앞 30쪽에서 유사 영역을 찾습니다.'
    : '선택 사항입니다. 앞 30쪽에서 유사 영역을 찾습니다.';
  $('remove-logo').hidden = !state.draftReference;
}
function closeSettings() { $('settings-dialog').close(); }

$('open-button').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return;
  try { await loadDocument(file); openSettings(); }
  catch (error) { busy(false); status(`PDF를 열지 못했습니다. 암호 또는 파일 형식을 확인하세요. ${error.message || ''}`); }
});
$('demo-button').addEventListener('click', loadDemo);
$('settings-button').addEventListener('click', openSettings);
$('close-settings').addEventListener('click', closeSettings);
$('cancel-settings').addEventListener('click', closeSettings);
$('logo-input').addEventListener('change', async event => {
  if (!event.target.files[0]) return;
  try { state.draftReference = await loadReference(event.target.files[0]); updateLogoStatus(); $('form-error').hidden = true; }
  catch (error) { $('form-error').textContent = error.message; $('form-error').hidden = false; }
});
$('remove-logo').addEventListener('click', () => {
  state.draftReference = null; $('logo-input').value = ''; updateLogoStatus();
});
$('settings-form').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const terms = parseTerms($('terms').value);
    const pageRule = parsePageRule($('limit').value, $('exclude').value);
    state.reference = state.draftReference;
    state.options = { terms, pageRule, detectContacts: $('contacts').checked,
      useOcr: $('ocr').checked, reference: state.reference };
    closeSettings(); await runScan();
  } catch (error) { $('form-error').textContent = error.message; $('form-error').hidden = false; }
});
$('prev').addEventListener('click', () => showPage(state.page - 1));
$('next').addEventListener('click', () => showPage(state.page + 1));
$('zoom').addEventListener('change', event => {
  $('paper').style.setProperty('--zoom', event.target.value);
  $('paper-area').scrollTo(0, 0);
});
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  state.filter = button.dataset.filter; updateFilters(); renderResults();
}));
$('help-button').addEventListener('click', () => $('help-dialog').showModal());
$('close-help').addEventListener('click', () => $('help-dialog').close());
$('export-button').addEventListener('click', () => {
  if (!state.result) return;
  const record = { product: '가림선', exportedAt: new Date().toISOString(),
    file: state.file.name, fictionalSample: state.sample,
    settings: { terms: state.options.terms, pageRule: state.options.pageRule,
      detectContacts: state.options.detectContacts, useOcr: state.options.useOcr,
      referenceImageUsed: !!state.options.reference },
    ...state.result, issues: state.result.issues.map(issue => ({ ...issue, reviewed: state.reviewed.has(issue.id) })),
    disclaimer: '검토 후보 기록입니다. 공고 원문 및 제출본을 담당자가 확인해야 합니다.' };
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = '가림선_검수기록.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

loadDemo();
