"""Generate fictional test documents. Requires reportlab and Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader

root = Path(__file__).resolve().parents[1]
out = root / 'public' / 'demo'
out.mkdir(parents=True, exist_ok=True)
font = root / 'assets' / 'fonts' / 'NanumGothic-Regular.ttf'
pdfmetrics.registerFont(TTFont('Nanum', str(font)))
logo = Image.new('RGB', (420, 120), '#ffffff')
draw = ImageDraw.Draw(logo)
draw.polygon([(12, 88), (51, 14), (90, 88), (65, 88), (51, 57), (37, 88)], fill='#125d69')
draw.rectangle((98, 17, 104, 100), fill='#e66c43')
draw.text((120, 33), '해솔테스트웍스', font=ImageFont.truetype(str(font), 36), fill='#153d4b')
logo.save(out / 'reference-logo.png')

pdf = canvas.Canvas(str(out / 'sample-evaluation.pdf'), pagesize=A4)
pdf.setTitle('평가본 검수 실습'); pdf.setAuthor('해솔테스트웍스'); pdf.setSubject('가상 자료')
w, h = A4
def heading(title, page):
    pdf.setFillColorRGB(.09, .24, .29)
    pdf.setFont('Nanum', 23); pdf.drawString(48, h-75, title)
    pdf.setStrokeColorRGB(.82, .86, .85); pdf.line(48, h-94, w-48, h-94)
    pdf.setFont('Nanum', 9); pdf.drawString(48, 35, f'가상 평가본 / {page}')
heading('사업 수행 계획', 1)
pdf.setFont('Nanum', 13)
pdf.drawString(48, h-140, '제안 기관 해솔테스트웍스')
pdf.drawString(48, h-170, '사업 담당 윤샘플')
pdf.drawString(48, h-215, '수행 일정과 담당 업무를 단계별로 검토합니다.')
pdf.showPage()
heading('수행 조직', 2)
pdf.drawImage(ImageReader(logo), 48, h-210, width=210, height=60)
pdf.setFont('Nanum', 13); pdf.drawString(48, h-250, '조직별 역할은 아래 기준에 따라 배분합니다.')
pdf.showPage()
heading('품질 관리', 3)
pdf.setFont('Nanum', 13); pdf.drawString(48, h-140, '검토 결과를 기록하고 변경 사항을 관리합니다.')
pdf.showPage(); pdf.save()

# A raster-only page for the optional local OCR test.
fixtures = root / 'tests' / 'fixtures'
fixtures.mkdir(parents=True, exist_ok=True)
scan = Image.new('RGB', (1200, 600), 'white')
ImageDraw.Draw(scan).text((90, 170), '해솔테스트웍스', font=ImageFont.truetype(str(font), 82), fill='black')
scan_pdf = canvas.Canvas(str(fixtures / 'scanned.pdf'), pagesize=A4)
scan_pdf.setTitle('가상 스캔 시험')
scan_pdf.drawImage(ImageReader(scan), 40, 400, width=510, height=255)
scan_pdf.showPage(); scan_pdf.save()
