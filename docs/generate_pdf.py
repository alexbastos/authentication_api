from pathlib import Path
import re
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Preformatted, ListFlowable, ListItem

ROOT = Path(__file__).parent
src = (ROOT / 'GUIA_NOVOS_MICROSSERVICOS.md').read_text(encoding='utf-8')
out = ROOT / 'GUIA_NOVOS_MICROSSERVICOS_CAPTAGOV.pdf'

styles = getSampleStyleSheet()
styles.add(ParagraphStyle('Cover', parent=styles['Title'], fontName='Helvetica-Bold', fontSize=24, leading=30, alignment=TA_CENTER, textColor=colors.HexColor('#123B5D'), spaceAfter=14))
styles.add(ParagraphStyle('Subtitle', parent=styles['Normal'], fontSize=12, leading=17, alignment=TA_CENTER, textColor=colors.HexColor('#425466')))
styles.add(ParagraphStyle('H1x', parent=styles['Heading1'], fontSize=17, leading=21, textColor=colors.HexColor('#123B5D'), spaceBefore=12, spaceAfter=8))
styles.add(ParagraphStyle('H2x', parent=styles['Heading2'], fontSize=13, leading=17, textColor=colors.HexColor('#1B6B87'), spaceBefore=9, spaceAfter=5))
styles.add(ParagraphStyle('Bodyx', parent=styles['BodyText'], fontSize=9.5, leading=13.5, spaceAfter=6))
styles.add(ParagraphStyle('Small', parent=styles['Normal'], fontSize=8, leading=10, textColor=colors.HexColor('#607080')))

def esc(s):
    return s.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')

def footer(canvas, doc):
    canvas.saveState(); canvas.setFont('Helvetica', 8); canvas.setFillColor(colors.HexColor('#607080'))
    canvas.drawString(18*mm, 12*mm, 'CaptaGov • Guia de novos microserviços')
    canvas.drawRightString(192*mm, 12*mm, f'Página {doc.page}')
    canvas.restoreState()

story = [Spacer(1, 35*mm), Paragraph('Guia de preparação de novos microserviços', styles['Cover']), Paragraph('Integração com authentication_api, captagov_frontend e captagov_terraform', styles['Subtitle']), Spacer(1, 12*mm), Paragraph('Documento de referência técnica • Setembro de 2026', styles['Subtitle']), PageBreak(), Paragraph('Sumário', styles['H1x'])]
headings=[]
for line in src.splitlines():
    if line.startswith('## '): headings.append(line[3:])
for i,h in enumerate(headings,1): story.append(Paragraph(f'{i}. {esc(h)}', styles['Bodyx']))
story.append(PageBreak())
lines = src.splitlines(); i=0; in_code=False; code=[]; bullets=[]
def flush_bullets():
    global bullets
    if bullets:
        story.append(ListFlowable([ListItem(Paragraph(esc(x), styles['Bodyx'])) for x in bullets], bulletType='bullet', leftIndent=14))
        bullets=[]
while i < len(lines):
    line=lines[i]
    if line.startswith('# '): i+=1; continue
    if line.startswith('```'):
        flush_bullets(); in_code=not in_code
        if not in_code and code: story.append(Preformatted('\n'.join(code), styles['Code'])); code=[]
        i+=1; continue
    if in_code: code.append(line); i+=1; continue
    if line.startswith('- '): bullets.append(line[2:]); i+=1; continue
    flush_bullets()
    if line.startswith('## '): story.append(Paragraph(esc(line[3:]), styles['H1x']))
    elif line.startswith('### '): story.append(Paragraph(esc(line[4:]), styles['H2x']))
    elif line.strip():
        text=esc(line)
        text=re.sub(r'`([^`]+)`', r'<font name="Courier">\1</font>', text)
        text=re.sub(r'https?://[^ ]+', lambda m: f'<link href="{m.group(0)}" color="#1B6B87">{m.group(0)}</link>', text)
        story.append(Paragraph(text, styles['Bodyx']))
    else: story.append(Spacer(1, 2))
    i+=1
flush_bullets()
doc=SimpleDocTemplate(str(out), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=17*mm, bottomMargin=18*mm, title='Guia de novos microservicos CaptaGov', author='CaptaGov')
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print(out)
