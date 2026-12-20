"""Browser checks. Start npm run dev -- --port 4173 first.
Requires Python playwright and Chrome. Set CHROME_PATH to override the executable.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get('GARIMLINE_URL', 'http://127.0.0.1:4173/')
CHROME = os.environ.get('CHROME_PATH', 'C:/Program Files/Google/Chrome/Application/chrome.exe')
errors, external = [], []
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=CHROME, headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda request: external.append(request.url)
            if not request.url.startswith((URL.rstrip('/'), 'blob:', 'data:')) else None)
    page.goto(URL, wait_until='networkidle')
    page.wait_for_function("document.querySelector('#issue-count').textContent === '5건'", timeout=30000)
    assert '로고 비교' in page.locator('#issues').inner_text()
    assert '문서 속성' in page.locator('#issues').inner_text()
    page.get_by_role('button', name='로고 비교', exact=False).click()
    assert page.locator('#page-number').inner_text() == '2 / 3'
    assert page.locator('.highlight.selected').count() >= 1
    page.get_by_role('button', name='확인함으로 기록').first.click()
    page.get_by_role('button', name='확인 기록', exact=True).click()
    assert page.locator('.issue').count() == 1
    with page.expect_download() as download_info:
        page.get_by_role('button', name='검수 기록').click()
    record = json.loads(Path(download_info.value.path()).read_text(encoding='utf-8'))
    assert record['fictionalSample'] and any(issue['reviewed'] for issue in record['issues'])
    page.get_by_role('button', name='검수 설정').click()
    page.locator('#ocr').check()
    page.get_by_role('button', name='검수 실행').click()
    page.wait_for_function("document.querySelector('#export-button').disabled === false", timeout=180000)
    assert '검토 후보' in page.locator('#summary').inner_text()
    assert '검사를 완료하지 못했습니다' not in page.locator('#notes').inner_text()
    page.locator('#file-input').set_input_files(str(ROOT / 'public/demo/sample-evaluation.pdf'))
    page.locator('#settings-dialog').wait_for(state='visible')
    page.locator('#terms').fill('해솔테스트웍스')
    page.locator('#limit').fill('3')
    page.get_by_role('button', name='검수 실행').click()
    page.wait_for_function("document.querySelector('#export-button').disabled === false", timeout=30000)
    assert '쪽수 한도 초과' not in page.locator('#issues').inner_text()
    assert '금지어 후보 발견' in page.locator('#issues').inner_text()
    page.locator('#file-input').set_input_files(str(ROOT / 'tests/fixtures/scanned.pdf'))
    page.locator('#settings-dialog').wait_for(state='visible')
    page.locator('#terms').fill('해솔테스트웍스')
    page.locator('#ocr').check()
    page.get_by_role('button', name='검수 실행').click()
    page.wait_for_function("document.querySelector('#export-button').disabled === false", timeout=180000)
    assert '이미지 글자' in page.locator('#issues').inner_text(), page.locator('#notes').inner_text()
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    page.get_by_role('button', name='검수 방법').click()
    assert page.locator('#help-dialog').is_visible()
    page.get_by_role('button', name='도움말 닫기').click()
    if os.environ.get('SCREENSHOT_DIR'):
        output = Path(os.environ['SCREENSHOT_DIR']); output.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(output / 'mobile.png'), full_page=True)
    browser.close()
assert not errors, errors
assert not external, external
print('Browser checks passed. No external requests or page errors.')
