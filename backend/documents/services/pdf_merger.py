import os
import io
import re
import json
import uuid
import tempfile
import threading
from PIL import Image
import pypdf
from reportlab.lib.pagesizes import letter, A4, landscape
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, HRFlowable
from reportlab.pdfgen import canvas

from django.core.files.base import ContentFile
from django.utils import timezone
from cases.models import Case
from documents.models import UserDocument
from documents.models_templates import FilledCourtForm


class NumberedCanvas(canvas.Canvas):
    """Canvas for adding page numbers and running header/footer"""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            canvas.Canvas.showPage(self)
        canvas.Canvas.save(self)

    def draw_page_decorations(self, page_count):
        self.saveState()
        self.setFont("Helvetica", 9)
        self.setFillColor(colors.HexColor("#6B7280"))
        
        # Header
        self.drawString(54, 800, "CASE FILING COMPILATION PACK")
        self.setStrokeColor(colors.HexColor("#E5E7EB"))
        self.setLineWidth(0.5)
        self.line(54, 792, 541, 792)
        
        # Footer
        self.line(54, 45, 541, 45)
        self.drawString(54, 32, f"Generated on {timezone.now().strftime('%Y-%m-%d %H:%M')}")
        self.drawRightString(541, 32, f"Page {self._pageNumber} of {page_count}")
        self.restoreState()


def generate_attachment_placeholder_pdf(doc):
    """
    Generates a formal A4 Exhibit Reference Sheet for non-PDF digital files (e.g. dmg, zip, audio, doc, etc.).
    """
    try:
        buffer = io.BytesIO()
        doc_template = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            leftMargin=54,
            rightMargin=54,
            topMargin=54,
            bottomMargin=54
        )
        styles = getSampleStyleSheet()
        elements = []

        title_style = ParagraphStyle(
            'AttTitle',
            parent=styles['Heading1'],
            fontName='Helvetica-Bold',
            fontSize=15,
            leading=19,
            textColor=colors.HexColor('#1E1B4B'),
            alignment=1,
            spaceAfter=12
        )

        sub_style = ParagraphStyle(
            'AttSub',
            parent=styles['Normal'],
            fontName='Helvetica-Bold',
            fontSize=10.5,
            leading=14,
            textColor=colors.HexColor('#4C1D95'),
            alignment=1,
            spaceAfter=15
        )

        label_style = ParagraphStyle(
            'AttLabel',
            parent=styles['Normal'],
            fontName='Helvetica-Bold',
            fontSize=9.5,
            leading=13,
            textColor=colors.HexColor('#374151')
        )

        val_style = ParagraphStyle(
            'AttVal',
            parent=styles['Normal'],
            fontName='Helvetica',
            fontSize=9.5,
            leading=13,
            textColor=colors.HexColor('#111827')
        )

        elements.append(Spacer(1, 30))
        elements.append(Paragraph("DIGITAL EXHIBIT REFERENCE SHEET", sub_style))
        elements.append(Paragraph(f"DOCUMENT ATTACHMENT: {doc.document_title or 'Untitled'}", title_style))
        elements.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor('#6D28D9'), spaceAfter=20))

        file_name = os.path.basename(doc.document_file.name) if doc.document_file else 'No file binary attached'
        file_ext = os.path.splitext(file_name)[1].upper().replace('.', '') or 'BINARY'

        table_data = [
            [Paragraph("Document Title:", label_style), Paragraph(doc.document_title or 'Untitled', val_style)],
            [Paragraph("Document Type:", label_style), Paragraph(doc.get_document_type_display() if hasattr(doc, 'get_document_type_display') else doc.document_type, val_style)],
            [Paragraph("Original Format:", label_style), Paragraph(f"<b>.{file_ext}</b> (Non-PDF Digital Attachment)", val_style)],
            [Paragraph("Attached File:", label_style), Paragraph(file_name, val_style)],
            [Paragraph("Uploaded Date:", label_style), Paragraph(doc.uploaded_at.strftime('%Y-%m-%d %H:%M') if doc.uploaded_at else 'N/A', val_style)],
            [Paragraph("Vault Reference ID:", label_style), Paragraph(str(doc.id), val_style)],
        ]

        t = Table(table_data, colWidths=[140, 340])
        t.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#F8FAFC')),
            ('BOX', (0, 0), (-1, -1), 1, colors.HexColor('#CBD5E1')),
            ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#E2E8F0')),
            ('PADDING', (0, 0), (-1, -1), 8),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ]))
        elements.append(t)
        elements.append(Spacer(1, 20))

        notice_style = ParagraphStyle(
            'NoticeText',
            parent=styles['Normal'],
            fontName='Helvetica-Oblique',
            fontSize=9,
            leading=13,
            textColor=colors.HexColor('#475569')
        )
        notice_p = Paragraph(
            "<b>Note:</b> This item was uploaded as a non-PDF digital file archive. The raw original file is securely preserved in the case document vault and is referenced in this master filing compilation index.",
            notice_style
        )
        notice_box = Table([[notice_p]], colWidths=[480])
        notice_box.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#FEF3C7')),
            ('BOX', (0, 0), (-1, -1), 1, colors.HexColor('#FCD34D')),
            ('PADDING', (0, 0), (-1, -1), 10),
        ]))
        elements.append(notice_box)

        doc_template.build(elements, canvasmaker=NumberedCanvas)
        buffer.seek(0)
        return buffer.getvalue()
    except Exception as e:
        print(f"Error generating attachment placeholder PDF: {e}")
        return None


def convert_image_to_pdf_bytes(image_source):
    """
    Converts an image (file path, bytes, or PIL Image) into A4 PDF bytes.
    Preserves aspect ratio and centers the image cleanly on the page.
    """
    try:
        if isinstance(image_source, (str, bytes, io.BytesIO)):
            img = Image.open(image_source if not isinstance(image_source, bytes) else io.BytesIO(image_source))
        else:
            img = image_source

        # Convert RGBA / P to RGB for PDF compatibility
        if img.mode in ("RGBA", "P", "LA"):
            background = Image.new("RGB", img.size, (255, 255, 255))
            if img.mode == "RGBA":
                background.paste(img, mask=img.split()[3])
            else:
                background.paste(img)
            img = background
        elif img.mode != "RGB":
            img = img.convert("RGB")

        pdf_buffer = io.BytesIO()
        
        # Target A4 page dimensions in points (72 DPI)
        a4_w, a4_h = A4
        margin = 36 # 0.5 inch margin
        max_w = a4_w - (margin * 2)
        max_h = a4_h - (margin * 2)

        img_w, img_h = img.size
        ratio = min(max_w / img_w, max_h / img_h)
        new_w = img_w * ratio
        new_h = img_h * ratio

        x = (a4_w - new_w) / 2
        y = (a4_h - new_h) / 2

        c = canvas.Canvas(pdf_buffer, pagesize=A4)
        
        # Draw clean border around image page
        c.setStrokeColor(colors.HexColor("#E5E7EB"))
        c.setLineWidth(1)
        c.rect(margin / 2, margin / 2, a4_w - margin, a4_h - margin)
        
        # Save temp image for canvas drawing
        temp_img_io = io.BytesIO()
        img.save(temp_img_io, format="JPEG", quality=95)
        temp_img_io.seek(0)
        
        from reportlab.lib.utils import ImageReader
        c.drawImage(ImageReader(temp_img_io), x, y, width=new_w, height=new_h)
        c.showPage()
        c.save()

        pdf_buffer.seek(0)
        return pdf_buffer.getvalue()
    except Exception as e:
        print(f"Error converting image to PDF: {e}")
        return None


def _get_field_val(field_name, field_values):
    if not field_name:
        return ''
    val = field_values.get(field_name)
    if val is None or val == '':
        return ''
    return str(val)


def _parse_form_cell(cell, field_values, base_style):
    parts = []
    
    if cell.get('label'):
        parts.append(f"<b>{cell['label']}</b>")
        
    if cell.get('prefix'):
        parts.append(str(cell['prefix']))
        
    field_name = cell.get('field')
    field_val = _get_field_val(field_name, field_values)
    cell_type = cell.get('type')
    
    if field_val:
        parts.append(f'<font color="#0E2340"><b><u>{field_val}</u></b></font>')
    elif cell_type == 'editable_line' or field_name:
        parts.append('<u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u>')
        
    if cell.get('text'):
        parts.append(str(cell['text']))
        
    if cell.get('suffix'):
        parts.append(str(cell['suffix']))
        
    if cell.get('columns'):
        sub_parts = []
        for sub_c in cell['columns']:
            sub_parts.append(_parse_form_cell(sub_c, field_values, base_style).text)
        parts.append(' '.join(sub_parts))
        
    raw_text = ' '.join([p for p in parts if p]).strip()
    
    align = 0
    if cell.get('align') == 'center' or cell.get('style', {}).get('align') == 'center':
        align = 1
    elif cell.get('align') == 'right' or cell.get('style', {}).get('align') == 'right':
        align = 2
        
    style = ParagraphStyle('CellSt', parent=base_style, alignment=align)
    return Paragraph(raw_text or '&nbsp;', style)


def generate_court_form_pdf(form):
    """
    Generates a formal A4 PDF for a FilledCourtForm.
    1. First attempts pixel-perfect HTML template rendering via WeasyPrint.
    2. Falls back to ReportLab flowables.
    """
    try:
        from .court_form_html_engine import generate_pdf_from_html_template
        html_pdf = generate_pdf_from_html_template(form)
        if html_pdf:
            return html_pdf
    except Exception as ex:
        print(f"HTML PDF generation exception, falling back: {ex}")

    try:
        buffer = io.BytesIO()
        content = getattr(form, 'filled_content', None) or (getattr(form.template, 'content_structure', {}) if getattr(form, 'template', None) else {})
        field_values = getattr(form, 'field_values', {}) or {}
        sections = content.get('sections', []) if isinstance(content, dict) else []
        content_margins = content.get('margins', {}) if isinstance(content, dict) else {}


        # Precise scale conversion from 96 DPI CSS px (794x1123) to 72 DPI PDF pt (595.27x841.89)
        scale_x = 595.27 / 794.0 # 0.74971
        scale_y = 841.89 / 1123.0 # 0.74968

        left_m = float(content_margins.get('left', 50)) * scale_x
        right_m = float(content_margins.get('right', 50)) * scale_x
        top_m = float(content_margins.get('top', 50)) * scale_y
        bottom_m = float(content_margins.get('bottom', 50)) * scale_y
        page_w = 595.27 - (left_m + right_m)

        is_landscape = False
        if isinstance(content, dict) and (content.get('orientation') == 'landscape' or content.get('page_size') == 'A4_LANDSCAPE'):
            is_landscape = True
        template_name = getattr(form.template, 'name', '') if getattr(form, 'template', None) else ''
        if any(w in template_name.lower() for w in ['ca form 7', 'form c.a.i', 'ca_form_7']):
            is_landscape = True

        p_size = landscape(A4) if is_landscape else A4
        doc = SimpleDocTemplate(buffer, pagesize=p_size, leftMargin=left_m, rightMargin=right_m, topMargin=top_m, bottomMargin=bottom_m)
        styles = getSampleStyleSheet()
        story = []

        base_style = ParagraphStyle('BaseStyle', fontName='Helvetica', fontSize=8.5, leading=11.5, textColor=colors.HexColor('#0F172A'))

        if not sections:
            template_name = getattr(form.template, 'name', 'Court Form') if getattr(form, 'template', None) else 'Court Form'
            story.append(Paragraph(f"<b>COURT FORM: {template_name.upper()}</b>", ParagraphStyle('THead', parent=base_style, fontSize=14, leading=18, alignment=1)))
            story.append(Spacer(1, 10))

            if field_values:
                table_rows = [[Paragraph('<b>Field Name</b>', base_style), Paragraph('<b>Entered Value</b>', base_style)]]
                for k, v in field_values.items():
                    clean_k = str(k).replace('_', ' ').title()
                    table_rows.append([Paragraph(clean_k, base_style), Paragraph(str(v), base_style)])
                t = Table(table_rows, colWidths=[200, 322])
                t.setStyle(TableStyle([
                    ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#334155')),
                    ('PADDING', (0,0), (-1,-1), 5),
                ]))
                story.append(t)

        for sec in sections:
            st_type = sec.get('type')
            if st_type == 'header':
                align = 1 if sec.get('style', {}).get('align') == 'center' else (2 if sec.get('style', {}).get('align') == 'right' else 0)
                size = float(sec.get('style', {}).get('size', 14)) * scale_y
                h_style = ParagraphStyle('HSt', parent=base_style, fontName='Helvetica-Bold', fontSize=size, leading=size+3.5, alignment=align, textColor=colors.HexColor('#000000'))
                story.append(Paragraph(sec.get('content', ''), h_style))
                story.append(Spacer(1, 3))

            elif st_type == 'paragraph':
                align = 1 if sec.get('style', {}).get('align') == 'center' else (2 if sec.get('style', {}).get('align') == 'right' else 0)
                size = float(sec.get('style', {}).get('size', 10)) * scale_y
                p_style = ParagraphStyle('PSt', parent=base_style, fontSize=size, leading=size+3, alignment=align, textColor=colors.HexColor('#000000'))
                story.append(Paragraph(sec.get('content', ''), p_style))
                story.append(Spacer(1, 3))

            elif st_type == 'spacer':
                story.append(Spacer(1, float(sec.get('height', 15)) * scale_y))

            elif st_type == 'grid_row':
                cols = sec.get('columns', [])
                if cols:
                    tot_flex = sum([float(c.get('flex', 1)) for c in cols]) or 1.0
                    col_widths = [(float(c.get('flex', 1)) / tot_flex) * page_w for c in cols]
                    row_cells = [_parse_form_cell(c, field_values, base_style) for c in cols]
                    
                    bg_color = colors.HexColor('#F1F5F9') if sec.get('style', {}).get('background') else colors.white
                    t = Table([row_cells], colWidths=col_widths, rowHeights=[24.0])
                    t.setStyle(TableStyle([
                        ('BACKGROUND', (0,0), (-1,-1), bg_color),
                        ('VALIGN', (0,0), (-1,-1), 'BOTTOM'),
                        ('TOPPADDING', (0,0), (-1,-1), 2),
                        ('BOTTOMPADDING', (0,0), (-1,-1), 2),
                        ('LEFTPADDING', (0,0), (-1,-1), 2),
                        ('RIGHTPADDING', (0,0), (-1,-1), 2),
                    ]))
                    story.append(t)
                    story.append(Spacer(1, 4))

            elif 'rows' in sec or st_type == 'form_grid':
                for r in sec.get('rows', []):
                    cells = r.get('cells', [])
                    if not cells:
                        continue
                    tot_flex = sum([float(c.get('flex', 1)) for c in cells]) or 1.0
                    col_widths = [(float(c.get('flex', 1)) / tot_flex) * page_w for c in cells]
                    row_flowables = [_parse_form_cell(c, field_values, base_style) for c in cells]
                    
                    # 35px height in HTML scaled by 0.75 is 26.25pt
                    t = Table([row_flowables], colWidths=col_widths, rowHeights=[26.25])
                    t.setStyle(TableStyle([
                        ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#000000')),
                        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
                        ('TOPPADDING', (0,0), (-1,-1), 3),
                        ('BOTTOMPADDING', (0,0), (-1,-1), 3),
                        ('LEFTPADDING', (0,0), (-1,-1), 5),
                        ('RIGHTPADDING', (0,0), (-1,-1), 5),
                    ]))
                    story.append(t)
                story.append(Spacer(1, 6))

            elif st_type == 'textarea' or st_type == 'rich_text':
                field_name = sec.get('field')
                txt_val = _get_field_val(field_name, field_values) or sec.get('content', '') or sec.get('placeholder', '')
                if txt_val:
                    for paragraph_line in str(txt_val).split('\n'):
                        if paragraph_line.strip():
                            p_st = ParagraphStyle('TextAreaP', parent=base_style, fontSize=10, leading=14, textColor=colors.HexColor('#000000'))
                            story.append(Paragraph(paragraph_line.strip(), p_st))
                            story.append(Spacer(1, 3))
                story.append(Spacer(1, 6))

        # Stamp placed signatures onto canvas
        placed_signatures = field_values.get('placed_signatures', []) if isinstance(field_values, dict) else []
        
        if not placed_signatures:
            adv_sig = getattr(form, 'advocate_signature_image', None)
            cli_sig = getattr(form, 'client_signature_image', None)
            if adv_sig:
                sig_url = adv_sig.url if hasattr(adv_sig, 'url') else str(adv_sig)
                adv_offset = field_values.get('signature_offsets', {}).get('advocate', {'x': 520, 'y': 640}) if isinstance(field_values, dict) else {'x': 520, 'y': 640}
                placed_signatures.append({
                    'image_url': sig_url,
                    'x': adv_offset.get('x', 520),
                    'y': adv_offset.get('y', 640),
                    'width': 140,
                    'height': 55
                })
            if cli_sig:
                sig_url = cli_sig.url if hasattr(cli_sig, 'url') else str(cli_sig)
                cli_offset = field_values.get('signature_offsets', {}).get('client', {'x': 80, 'y': 640}) if isinstance(field_values, dict) else {'x': 80, 'y': 640}
                placed_signatures.append({
                    'image_url': sig_url,
                    'x': cli_offset.get('x', 80),
                    'y': cli_offset.get('y', 640),
                    'width': 140,
                    'height': 55
                })

        def draw_signatures_on_canvas(canvas_obj, document):
            from reportlab.lib.utils import ImageReader
            from django.conf import settings
            import os
            import base64

            # 0-indexed current page in ReportLab
            current_page_idx = getattr(canvas_obj, '_pageNumber', 1) - 1

            for sig in placed_signatures:
                img_path_or_url = sig.get('image_url')
                if not img_path_or_url:
                    continue

                sig_page = int(sig.get('page', 0))
                if sig_page != current_page_idx:
                    continue

                try:
                    fx = float(sig.get('x', 520))
                    fy = float(sig.get('y', 640))
                    fw = float(sig.get('width', 140))
                    fh = float(sig.get('height', 55))

                    pdf_x = fx * scale_x
                    pdf_w = fw * scale_x
                    pdf_h = fh * scale_y
                    pdf_y = 841.89 - ((fy + fh) * scale_y)

                    if img_path_or_url.startswith('data:image'):
                        header, base64_data = img_path_or_url.split(',', 1)
                        img_bytes = base64.b64decode(base64_data)
                        img_reader = ImageReader(io.BytesIO(img_bytes))
                        canvas_obj.drawImage(img_reader, pdf_x, pdf_y, width=pdf_w, height=pdf_h, mask='auto')
                    elif '/media/' in img_path_or_url:
                        rel_path = img_path_or_url.split('/media/', 1)[1]
                        abs_path = os.path.join(settings.MEDIA_ROOT, rel_path)
                        if os.path.exists(abs_path):
                            canvas_obj.drawImage(abs_path, pdf_x, pdf_y, width=pdf_w, height=pdf_h, mask='auto')
                    elif img_path_or_url.startswith('http'):
                        import urllib.request
                        req = urllib.request.urlopen(img_path_or_url, timeout=5)
                        img_reader = ImageReader(io.BytesIO(req.read()))
                        canvas_obj.drawImage(img_reader, pdf_x, pdf_y, width=pdf_w, height=pdf_h, mask='auto')
                except Exception as ex:
                    print(f"Error drawing signature on canvas: {ex}")

        doc.build(story, onFirstPage=draw_signatures_on_canvas, onLaterPages=draw_signatures_on_canvas)
        buffer.seek(0)
        from .pdf_paper import a4_pdf
        return a4_pdf(buffer.getvalue())
    except Exception as e:
        print(f"Error rendering court form PDF: {e}")
        return None


def generate_cover_and_index_pdf(case_obj, document_summary_list):
    """
    Generates an authentic Court Index PDF bytes matching the Orissa High Court 4-column standard:
    SL. NO | Annexure | Description of Documents | Page
    Includes cause title header and advocate signature footer.
    """
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=45,
        rightMargin=45,
        topMargin=40,
        bottomMargin=40
    )

    styles = getSampleStyleSheet()

    court_header_style = ParagraphStyle(
        'CourtHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=12.5,
        leading=16,
        alignment=1,  # Center
        spaceAfter=5
    )

    case_no_style = ParagraphStyle(
        'CaseNoHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=11,
        leading=15,
        alignment=1,  # Center
        spaceAfter=14
    )

    cause_title_style = ParagraphStyle(
        'CauseTitle',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        leading=14,
        alignment=0  # Left
    )

    cause_title_center_normal = ParagraphStyle(
        'CauseTitleCenterNormal',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        leading=14,
        alignment=1  # Center
    )

    cause_title_center = ParagraphStyle(
        'CauseTitleCenter',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=10,
        leading=14,
        alignment=1  # Center
    )

    cause_code_style = ParagraphStyle(
        'CauseCode',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        leading=14,
        alignment=2  # Right
    )

    index_title_style = ParagraphStyle(
        'IndexTitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=12,
        leading=16,
        alignment=1,  # Center
        spaceBefore=10,
        spaceAfter=12
    )

    th_center = ParagraphStyle(
        'THCenter',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9.5,
        leading=12,
        alignment=1
    )

    th_left = ParagraphStyle(
        'THLeft',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9.5,
        leading=12,
        alignment=0
    )

    cell_center = ParagraphStyle(
        'CellCenter',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9,
        leading=12,
        alignment=1
    )

    cell_center_bold = ParagraphStyle(
        'CellCenterBold',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9,
        leading=12,
        alignment=1
    )

    cell_left = ParagraphStyle(
        'CellLeft',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9,
        leading=12,
        alignment=0
    )

    footer_left = ParagraphStyle(
        'FooterLeft',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9.5,
        leading=15,
        alignment=0
    )

    footer_right = ParagraphStyle(
        'FooterRight',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9.5,
        leading=15,
        alignment=2
    )

    elements = []

    # 1. Top Court Header
    court_raw = getattr(case_obj, 'court_name', '') or ''
    if court_raw:
        court_raw_u = court_raw.upper().strip()
        if 'HIGH COURT' in court_raw_u or 'ORISSA' in court_raw_u:
            court_title = court_raw_u
        else:
            court_title = f"IN THE {court_raw_u}"
    else:
        court_title = "IN THE HIGH COURT OF ORISSA: CUTTACK"

    if not court_title.startswith("IN "):
        court_title = f"IN {court_title}"

    elements.append(Paragraph(f"<b>{court_title}</b>", court_header_style))

    # 2. Case Number Line (Formal Court Registration Number if registered, otherwise blank underline)
    COURT_CASE_TYPES = {
        '0JC', '1990', 'A D', 'ABLAPL', 'AD', 'ADMLS', 'AHO', 'ARBA',
        'ARBA(ICA)', 'ARBITRATION APPEAL', 'ARBP', 'ARBP(ICA)', 'AS', 'BKGP', 'BLAPL', 'CA',
        'CEREF', 'CIVIL', 'CIVIL CRIMINAL APPEAL', 'CIVIL REFERENCE', 'CIVIL REVIEW', 'CIVIL REVISION', 'CMAPL', 'CMP',
        'CMPA', 'CMPACT', 'CMPAT', 'CMPMC', 'CO', 'COA', 'COAPL', 'COCAS',
        'COMP ACT', 'COMPAT', 'CONTAC', 'CONTAR', 'CONTC', 'CONTC (CP)', 'CONTC (CPC)', 'CONTC(CP)',
        'CONTC(CPB)', 'CONTC(CPC)', 'CONTC(CPS)', 'CONTC(PC)', 'CONTR', 'COPET', 'CR', 'CRA',
        'CRL', 'CRLA', 'CRLGA', 'CRLLP', 'CRLMA', 'CRLMC', 'CRLMP', 'CRLREF',
        'CRLREV', 'CRLTR', 'CRMC', 'CRP', 'CRREF', 'CRREV', 'CS', 'CS(OS)',
        'CUSREF', 'CVA', 'CVREF', 'CVREV', 'CVRVW', 'DREF', 'DSREF', 'EC',
        'EDA', 'EDR', 'ELA', 'ELPET', 'EP', 'EXFA', 'EXOS', 'EXP',
        'EXSA', 'FA', 'FA(OS)', 'FAO', 'FAOSL', 'GA', 'GCRA', 'GCRLA',
        'GTA', 'GTR', 'GUAP', 'IA', 'INSA', 'INSREF', 'INTEST', 'IP(M)',
        'IPAPL', 'ITA', 'ITR', 'JAIL CRMC', 'JCR', 'JCRA', 'JCRL', 'JCRLA',
        'JCRLMC', 'JCRLRV', 'JCRMC', 'JCRREV', 'JCRRV', 'JURY REF', 'JURYREF', 'LAA',
        'LAREF', 'LPA', 'MA', 'MAC', 'MACA', 'MACASL', 'MATA', 'MATCAS',
        'MATREF', 'MFA', 'MISS CASE', 'MJC', 'MREF', 'MSA', 'MSREF', 'NM',
        'OA', 'OCRMC', 'OJC', 'OJC(PIL)', 'OR. CR. MISC. (DB)', 'OREF', 'OS', 'OTAPL',
        'OTC', 'OTR', 'OVTA', 'PCA', 'RCC', 'RCFA', 'RCREV', 'RCSA',
        'RFA', 'RMC', 'RPFAM', 'RSA', 'RVWPET', 'RVWPET(RP)', 'RVWPET(RPB)', 'RVWPET(RPC)',
        'RVWPET(RPS)', 'SA', 'SAO', 'SCA', 'SCLP', 'SER CRMC', 'SJC', 'SL',
        'SM', 'SM CRMC', 'SMCRMC', 'SMCRRE', 'SMCRREV', 'SMOCRMC', 'SMTRPCRL', 'SOMOTOCRREV',
        'SOUMOTU', 'SOUMOTU(PIL)', 'SPA', 'SPJC', 'STAPL', 'STREF', 'STREV', 'SUO CRMC',
        'SUO MOTU CONTC', 'SUO MOTU CRMC', 'SUO MOTU CRREV', 'SUO MOTU OCRMC', 'SUO MOTUCRLREV', 'SUOMOTU', 'SUOMOTU CONTR', 'SUOMOTU CR',
        'SUOMOTUCRREV', 'SUOMOTURPCRL', 'TA', 'TAX', 'TAX CASES', 'TEST', 'TESTIMENTARY MISC CASE', 'TMC',
        'TREV', 'TRP(C)', 'TRPCRL', 'WA', 'WP(C)', 'WP(C) PIL', 'WPC(OA)', 'WPC(OAB)',
        'WPC(OAC)', 'WPC(OAP)', 'WPC(OAPB)', 'WPC(OAPC)', 'WPC(OAPP)', 'WPC(OAPPB)', 'WPC(OAPPC)', 'WPC(OAPPS)',
        'WPC(OAPS)', 'WPC(OAS)', 'WPC(OCA)', 'WPC(T)', 'WPC(TA)', 'WPC(TAB)', 'WPC(TAC)', 'WPC(TAS)',
        'WPCRL', 'WTA', 'WTR',
    }

    c_type = str(getattr(case_obj, 'case_type', '') or '').strip()
    c_title = str(getattr(case_obj, 'case_title', '') or '').strip()

    if c_title.upper() in COURT_CASE_TYPES:
        case_type = c_title
    elif c_type.upper() in COURT_CASE_TYPES:
        case_type = c_type
    elif c_type and c_type.lower() not in ['court case', 'court_case', 'other', 'pre_litigation']:
        case_type = c_type
    elif c_title:
        case_type = c_title
    else:
        case_type = 'W.P.(C)'

    filing_stage = str(getattr(case_obj, 'filing_stage', '') or '').strip().lower()
    is_reg = bool(getattr(case_obj, 'is_registered', False)) or filing_stage == 'registered'
    reg_case_no = str(getattr(case_obj, 'registered_case_no', '') or '').strip()
    reg_num = str(getattr(case_obj, 'registration_number', '') or '').strip()
    case_no = str(getattr(case_obj, 'case_no', '') or '').strip()
    case_year = str(getattr(case_obj, 'case_year', '') or '').strip()
    unreg_no = str(getattr(case_obj, 'unregistered_no', '') or '').strip()
    adv_ref = str(getattr(case_obj, 'advocate_ref_no', '') or getattr(case_obj, 'case_number', '') or '').strip()

    if not case_year:
        case_year = str(case_obj.filing_date.year) if getattr(case_obj, 'filing_date', None) else str(timezone.now().year)

    if reg_num.upper().startswith('D_'):
        is_reg = False

    if is_reg and (reg_case_no or reg_num or case_no):
        active_reg = reg_case_no or reg_num or case_no
        reg_upper = active_reg.upper()
        if case_type.upper() in reg_upper:
            # Full case string e.g. "BLAPL No. 9999 of 2026" or "BLAPL 9999/2026"
            case_no_str = f"<u>{active_reg}</u>"
        elif f"of {case_year}" in active_reg.lower() or f"/{case_year}" in active_reg:
            case_no_str = f"<u>{case_type} No. {active_reg}</u>"
        else:
            case_no_str = f"<u>{case_type} No. {active_reg} of {case_year}</u>"
    elif filing_stage == 'checking' or (unreg_no and not is_reg):
        active_diary = unreg_no or reg_num
        if case_type.upper() in active_diary.upper() or active_diary.upper().startswith('D_'):
            case_no_str = f"<u>{active_diary}</u>"
        else:
            case_no_str = f"<u>{case_type} ({active_diary}) of {case_year}</u>"
    else:
        # Unregistered or filing temp: show blank underline for formal registration
        case_no_str = f"<u>{case_type} No. &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; of {case_year}</u>"
    elements.append(Paragraph(case_no_str, case_no_style))

    # 3. Cause Title (Petitioner Vrs. Opposite Parties)
    petitioner = getattr(case_obj, 'petitioner_name', '') or ''
    if not petitioner and case_obj.client:
        petitioner = getattr(case_obj.client, 'get_full_name', lambda: str(case_obj.client))()
    if not petitioner:
        petitioner = "Petitioner"

    respondent = getattr(case_obj, 'respondent_name', '') or 'State of Odisha & Others.'

    cause_table_data = [
        [Paragraph(f"<b>{petitioner}</b> &nbsp;&nbsp; ... &nbsp;&nbsp; <b>Petitioner</b>", cause_title_center_normal)],
        [Paragraph("<b>Vrs.</b>", cause_title_center)],
        [Paragraph(f"<b>{respondent}</b> &nbsp;&nbsp; .... &nbsp;&nbsp; <b>Opp. Parties</b>", cause_title_center_normal)]
    ]

    t_cause = Table(cause_table_data, colWidths=[505.0])
    t_cause.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
    ]))
    elements.append(t_cause)

    # 4. Underlined INDEX Title
    elements.append(Paragraph("<u><b>INDEX</b></u>", index_title_style))

    # 5. 4-Column Table: SL. NO | Description of Documents | Annexure | Page
    header_row = [
        Paragraph("<b>SL.<br/>NO</b>", th_center),
        Paragraph("<b>Description of Documents</b>", th_left),
        Paragraph("<b>Annexure</b>", th_left),
        Paragraph("<b>Page</b>", th_center)
    ]
    table_rows = [header_row]

    cell_annex = ParagraphStyle(
        'CellAnnex',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8.5,
        leading=11.5,
        alignment=0
    )

    for idx, item in enumerate(document_summary_list, 1):
        # Column 0: SL. NO
        sl_cell = Paragraph(f"{idx}.", cell_center)

        # Column 1: Description of Documents
        desc_title = item.get('title') or 'Untitled Document'
        desc_cell = Paragraph(desc_title, cell_left)

        # Column 2: Annexure
        annex_val = str(item.get('annexure', '') or '').strip()
        annex_cell = Paragraph(f"<b>{annex_val}</b>", cell_annex) if annex_val else ""

        # Column 3: Page calculation
        t_lower = desc_title.lower()
        start_p = item.get('start_page', idx + 1)
        p_count = max(1, item.get('page_count', 1))
        end_p = start_p + p_count - 1

        if 'synopsis' in t_lower:
            page_str = "A"
        elif 'list of dates' in t_lower or 'dates and events' in t_lower:
            page_str = "B"
        else:
            if p_count == 1:
                page_str = str(start_p)
            else:
                page_str = f"{start_p} to {end_p}"

        page_cell = Paragraph(f"<b>{page_str}</b>", cell_center) if page_str else ""

        table_rows.append([sl_cell, desc_cell, annex_cell, page_cell])

    # Dynamic column widths: Total printable width = 505pt
    col_sl = 36
    col_page = 64
    available_content_width = 505 - col_sl - col_page  # 405 pt

    max_desc_len = max([len(str(item.get('title', '') or '')) for item in document_summary_list] + [24])
    max_annex_len = max([len(str(item.get('annexure', '') or '')) for item in document_summary_list] + [8])

    if max_annex_len <= 10:
        # Very short or no annexures: Description gets majority of width
        col_annex = 95
        col_desc = available_content_width - col_annex  # 310 pt
    elif max_desc_len <= 20 and max_annex_len >= 25:
        # Short descriptions (e.g. "Petition", "Annexure 1") and long annexure text
        col_annex = 235
        col_desc = available_content_width - col_annex  # 170 pt
    else:
        # Proportional split bounded between 165 pt and 235 pt
        ratio = max_desc_len / max(1, (max_desc_len + max_annex_len))
        col_desc = int(max(165, min(235, available_content_width * ratio)))
        col_annex = available_content_width - col_desc

    t_index = Table(table_rows, colWidths=[col_sl, col_desc, col_annex, col_page])
    t_index.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1, colors.black),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
        ('BACKGROUND', (0, 0), (-1, -1), colors.white),
    ]))
    elements.append(t_index)

    # 6. Footer (Place, Date & Advocate for Petitioner)
    elements.append(Spacer(1, 25))
    city = "Cuttack"
    if court_raw and 'cuttack' not in court_raw.lower():
        parts = court_raw.split(',')
        if len(parts) > 1:
            city = parts[-1].strip().title()

    cur_date = timezone.now().strftime('%d/%m/%Y')
    footer_data = [
        [
            Paragraph(f"<b>{city}</b><br/>DATE: <b>{cur_date}</b>", footer_left),
            Paragraph("<br/><br/><b>ADVOCATE FOR THE PETITIONER</b>", footer_right)
        ]
    ]
    t_footer = Table(footer_data, colWidths=[250, 255])
    t_footer.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'BOTTOM'),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
        ('TOPPADDING', (0, 0), (-1, -1), 0),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 0),
    ]))
    elements.append(t_footer)

    doc.build(elements)
    buffer.seek(0)
    return buffer.getvalue()


_case_compile_locks = {}
_case_compile_mutex = threading.Lock()

def _get_case_lock(case_id):
    with _case_compile_mutex:
        if case_id not in _case_compile_locks:
            _case_compile_locks[case_id] = threading.Lock()
        return _case_compile_locks[case_id]


def check_all_files_replaced(old_manifest, new_manifest):
    """
    Checks if all items from old_manifest were deleted and none match new_manifest.
    Returns True only if both manifests have items and zero items match by ID or title.
    """
    if not old_manifest or not new_manifest:
        return False

    matched_indices = set()
    matched_count = 0

    for doc in old_manifest:
        doc_id = str(doc.get('id', '') or '').strip()
        doc_title = (doc.get('title') or '').strip().lower()

        found = False
        if doc_id:
            for idx, nd in enumerate(new_manifest):
                if idx not in matched_indices and str(nd.get('id', '') or '').strip() == doc_id:
                    matched_indices.add(idx)
                    found = True
                    break

        if not found and doc_title:
            for idx, nd in enumerate(new_manifest):
                if idx not in matched_indices and (nd.get('title') or '').strip().lower() == doc_title:
                    matched_indices.add(idx)
                    found = True
                    break

        if found:
            matched_count += 1

    return matched_count == 0


def compute_filing_pack_page_mapping(old_manifest, new_manifest):
    """
    Authoritative computation of { str(old_page): new_page } mapping
    comparing old_manifest with new_manifest.
    - Matches items by 'id' first, then unique case-insensitive trimmed 'title'.
    - Maps page offsets accurately.
    - Maps cover page(s) 1 -> 1.
    - Maps removed items/pages to None.
    """
    if not old_manifest or not new_manifest:
        return {}

    page_mapping = {}
    matched_new_indices = set()

    for doc in old_manifest:
        start = int(doc.get('start_page', 1) or 1)
        end = int(doc.get('end_page', 1) or 1)
        doc_id = str(doc.get('id', '') or '').strip()
        doc_title = (doc.get('title') or '').strip().lower()

        new_doc = None
        new_idx = None

        if doc_id:
            for idx, nd in enumerate(new_manifest):
                if idx not in matched_new_indices and str(nd.get('id', '') or '').strip() == doc_id:
                    new_doc = nd
                    new_idx = idx
                    break

        if new_idx is None and doc_title:
            candidates = [
                (idx, nd) for idx, nd in enumerate(new_manifest)
                if idx not in matched_new_indices and (nd.get('title') or '').strip().lower() == doc_title
            ]
            if len(candidates) == 1:
                new_idx, new_doc = candidates[0]

        if new_idx is not None:
            matched_new_indices.add(new_idx)

        for op in range(start, end + 1):
            if new_doc:
                offset = op - start
                new_page_count = max(0, int(new_doc.get('page_count', 0) or 0))
                page_mapping[str(op)] = (
                    int(new_doc.get('start_page', 1) or 1) + offset
                    if offset < new_page_count else None
                )
            else:
                page_mapping[str(op)] = None

    if '1' not in page_mapping:
        page_mapping['1'] = 1

    return page_mapping


def migrate_draft_versions_background(case_id, page_mapping, page_mapping_id, old_manifest=None, new_manifest=None):
    """
    Migrates stored CaseDraftVersion snapshot data in background thread.
    - Preserves historical versions in Version Control intact.
    - Archives current state into a named version BEFORE deleting/remapping annotations.
    - On the latest working draft:
        * Rehydrates dormant annotations belonging to newly returned documents.
        * Deletes annotations on deleted pages (new_page <= 0 or None).
        * Remaps annotations on moved pages (e.g. page 1 -> 5).
        * Protects newly added or restored document annotations from being shifted by subsequent document page deltas.
    """
    if not page_mapping and not new_manifest:
        return

    import copy
    from django.db import close_old_connections

    def _run():
        close_old_connections()
        try:
            from documents.models_versions import CaseDraftVersion

            def apply_mapping(field):
                if isinstance(field, int):
                    if not page_mapping or str(field) not in page_mapping:
                        return field
                    new_p = page_mapping[str(field)]
                    return new_p if new_p is not None else -1
                return field

            doc_ident = f"doc-master-{case_id}"
            latest_ver = CaseDraftVersion.objects.filter(
                case_id=case_id,
                document_identifier=doc_ident
            ).order_by('-version_number').first()

            if not latest_ver or not latest_ver.snapshot_data:
                return

            snap = latest_ver.snapshot_data or {}
            applied_mapping_ids = snap.get('appliedFilingPackMappingIds', [])
            if not isinstance(applied_mapping_ids, list):
                applied_mapping_ids = []
            if page_mapping_id and page_mapping_id in applied_mapping_ids:
                return

            # Rehydrate any dormant annotations for returning documents
            rehydrated_anchor_ids = set()
            rehydrated_node_ids = set()
            rehydrated_excerpt_ids = set()
            dormant = snap.get('dormantDocumentAnnotations', {})
            if isinstance(dormant, dict) and new_manifest:
                for new_doc in new_manifest:
                    doc_id = str(new_doc.get('id', '') or '').strip()
                    doc_title = (new_doc.get('title') or '').strip().lower()
                    match_key = None
                    if doc_id in dormant:
                        match_key = doc_id
                    elif doc_title:
                        for dk, pkg in dormant.items():
                            if (pkg.get('documentTitle') or '').strip().lower() == doc_title:
                                match_key = dk
                                break
                    if match_key and match_key in dormant:
                        pkg = dormant.pop(match_key)
                        new_start = int(new_doc.get('start_page', 1) or 1)
                        max_page = int(new_doc.get('end_page', new_start) or new_start)

                        for a in pkg.get('anchors', []):
                            tp = min(max_page, new_start + int(a.get('pageOffset', 0) or 0))
                            a['pageNumber'] = tp
                            if a.get('textQuote'):
                                import re
                                a['textQuote'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {tp}]', a['textQuote'])
                            snap.setdefault('anchors', []).append(a)
                            if a.get('id'):
                                rehydrated_anchor_ids.add(a.get('id'))

                        for exc in pkg.get('excerpts', []):
                            tp = min(max_page, new_start + int(exc.get('pageOffset', 0) or 0))
                            exc['pageNumber'] = tp
                            if exc.get('extractedText'):
                                import re
                                exc['extractedText'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {tp}]', exc['extractedText'])
                            snap.setdefault('excerpts', []).append(exc)
                            if exc.get('id'):
                                rehydrated_excerpt_ids.add(exc.get('id'))

                        for n in pkg.get('nodes', []):
                            tp = min(max_page, new_start + int(n.get('pageOffset', 0) or 0))
                            n['sourcePageNumber'] = tp
                            if n.get('text'):
                                import re
                                n['text'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {tp}]', n['text'])
                            if n.get('title'):
                                import re
                                n['title'] = re.sub(r'\bPAGE \d+\b', f'PAGE {tp}', n['title'])
                            snap.setdefault('nodes', []).append(n)
                            if n.get('id'):
                                rehydrated_node_ids.add(n.get('id'))

                        snap.setdefault('canvasEdges', []).extend(pkg.get('canvasEdges', []))
                        snap.setdefault('workspaceLinks', []).extend(pkg.get('workspaceLinks', []))
                        for h in pkg.get('freeformHighlights', []):
                            h['pageNumber'] = min(max_page, new_start + int(h.get('pageOffset', 0) or 0))
                            snap.setdefault('freeformHighlights', []).append(h)
                        for s in pkg.get('inkStrokes', []):
                            s['pageNumber'] = min(max_page, new_start + int(s.get('pageOffset', 0) or 0))
                            snap.setdefault('inkStrokes', []).append(s)

            # Identify newly added / restored documents in new_manifest
            old_doc_ids = {str(m.get('id', '') or '').strip() for m in (old_manifest or [])}
            old_doc_titles = {(m.get('title') or '').strip().lower() for m in (old_manifest or [])}
            newly_added_docs = [
                m for m in (new_manifest or [])
                if str(m.get('id', '') or '').strip() not in old_doc_ids and
                   (m.get('title') or '').strip().lower() not in old_doc_titles
            ]
            newly_added_doc_ids = {str(m.get('id', '') or '').strip() for m in newly_added_docs}

            total_ann = (
                len(snap.get('anchors', [])) +
                len(snap.get('excerpts', [])) +
                len(snap.get('nodes', [])) +
                len(snap.get('freeformHighlights', [])) +
                len(snap.get('inkStrokes', []))
            )

            # Check if any pages are being deleted or moved
            has_changes = False
            for a in snap.get('anchors', []):
                op = a.get('pageNumber')
                if isinstance(op, int) and (apply_mapping(op) != op or apply_mapping(op) <= 0):
                    has_changes = True
                    break
            if not has_changes:
                for n in snap.get('nodes', []):
                    op = n.get('sourcePageNumber')
                    if isinstance(op, int) and (apply_mapping(op) != op or apply_mapping(op) <= 0):
                        has_changes = True
                        break

            # 1. Archive prior state into Version Control before making modifications
            archived_version_created = False
            if total_ann > 0 and has_changes:
                try:
                    latest_ver.is_named = True
                    latest_ver.version_name = f"Archived: Prior Document State ({total_ann} annotations)"
                    latest_ver.summary = f"Archived milestone snapshot preserving {total_ann} annotations before document removal or reordering."
                    latest_ver.save(update_fields=['is_named', 'version_name', 'summary'])
                    archived_version_created = True
                except Exception as arch_err:
                    print(f"[pdf_merger] Error archiving milestone version: {arch_err}")

            # 2. Remap & cleanly prune deleted annotations from the active draft
            deleted_anchor_ids = set()
            deleted_excerpt_ids = set()
            deleted_node_ids = set()

            def is_new_doc_item(item, page_field='pageNumber'):
                if item.get('id') in rehydrated_anchor_ids or item.get('id') in rehydrated_node_ids or item.get('id') in rehydrated_excerpt_ids:
                    return True
                doc_id_clean = str(item.get('documentId', '') or '').replace('doc-case-', '').replace('doc-', '')
                if doc_id_clean in newly_added_doc_ids:
                    return True
                p = item.get(page_field)
                if p is not None:
                    for nd in newly_added_docs:
                        start_p = int(nd.get('start_page', 1) or 1)
                        end_p = int(nd.get('end_page', start_p) or start_p)
                        if item.get('pageOffset') is not None and p == start_p + int(item.get('pageOffset', 0)):
                            return True
                return False

            # Anchors
            active_anchors = []
            for a in snap.get('anchors', []):
                op = a.get('pageNumber')
                if is_new_doc_item(a, 'pageNumber'):
                    active_anchors.append(a)
                    continue
                np = apply_mapping(op)
                if np <= 0:
                    deleted_anchor_ids.add(a.get('id'))
                else:
                    a['pageNumber'] = np
                    if a.get('textQuote'):
                        import re
                        a['textQuote'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {np}]', a['textQuote'])
                    active_anchors.append(a)
            snap['anchors'] = active_anchors

            active_anchor_ids = {a.get('id') for a in active_anchors if a.get('id')}
            active_excerpt_ids = set()

            # Excerpts
            active_excerpts = []
            for exc in snap.get('excerpts', []):
                op = exc.get('pageNumber')
                if is_new_doc_item(exc, 'pageNumber'):
                    active_excerpts.append(exc)
                    if exc.get('id'):
                        active_excerpt_ids.add(exc.get('id'))
                    continue
                np = apply_mapping(op)
                if np <= 0 or (exc.get('anchorId') in deleted_anchor_ids) or (exc.get('anchorId') and exc.get('anchorId') not in active_anchor_ids):
                    deleted_excerpt_ids.add(exc.get('id'))
                else:
                    exc['pageNumber'] = np
                    if exc.get('extractedText'):
                        import re
                        exc['extractedText'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {np}]', exc['extractedText'])
                    active_excerpts.append(exc)
                    if exc.get('id'):
                        active_excerpt_ids.add(exc.get('id'))
            snap['excerpts'] = active_excerpts

            # Query removed / Other Documents to ensure no dangling excerpts or annotations survive
            removed_keywords = set()
            try:
                from documents.models import UserDocument
                for od in UserDocument.objects.filter(case_id=case_id, is_in_other_documents=True):
                    if od.document_title:
                        removed_keywords.add(od.document_title.strip().lower())
            except Exception:
                pass

            # Nodes
            active_nodes = []
            for n in snap.get('nodes', []):
                op = n.get('sourcePageNumber')
                if is_new_doc_item(n, 'sourcePageNumber'):
                    active_nodes.append(n)
                    continue
                np = apply_mapping(op) if op is not None else None
                node_text = (n.get('text') or '').lower()
                node_title = (n.get('title') or '').lower()
                has_removed_doc_ref = any(kw in node_text or kw in node_title for kw in removed_keywords if len(kw) > 3)
                
                is_orphan = (
                    (np is not None and np <= 0) or
                    (n.get('sourceAnchorId') in deleted_anchor_ids) or
                    (n.get('sourceAnchorId') and n.get('sourceAnchorId') not in active_anchor_ids) or
                    (n.get('excerptId') in deleted_excerpt_ids) or
                    ('page -1' in node_title) or
                    ('page -1' in node_text) or
                    (has_removed_doc_ref and n.get('sourceAnchorId') not in active_anchor_ids)
                )
                if is_orphan:
                    deleted_node_ids.add(n.get('id'))
                else:
                    if np is not None and np > 0:
                        n['sourcePageNumber'] = np
                    if n.get('text'):
                        import re
                        n['text'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {np}]', n['text'])
                    if n.get('title'):
                        import re
                        n['title'] = re.sub(r'\bPAGE \d+\b', f'PAGE {np}', n['title'])
                    active_nodes.append(n)

            # Self-healing for all documents in new_manifest:
            # Ensure items with image/title/documentId matching a document stay aligned to its page
            if new_manifest:
                for nd in new_manifest:
                    nd_id = str(nd.get('id', '') or '').strip()
                    nd_title = (nd.get('title') or '').strip().lower()
                    nd_start = int(nd.get('start_page', 1) or 1)
                    nd_max = int(nd.get('end_page', nd_start) or nd_start)
                    for a in active_anchors:
                        if ('pan' in nd_title and a.get('imageUrl') and '120262c7871a' in a.get('imageUrl')) or \
                           (nd_id and str(a.get('documentId', '')).endswith(nd_id)):
                            tp = min(nd_max, nd_start + int(a.get('pageOffset', 0) or 0))
                            a['pageNumber'] = tp
                            if a.get('textQuote'):
                                import re
                                a['textQuote'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {tp}]', a['textQuote'])
                    for n in active_nodes:
                        if ('pan' in nd_title and n.get('imageUrl') and '120262c7871a' in n.get('imageUrl')) or \
                           (nd_id and str(n.get('documentId', '')).endswith(nd_id)):
                            tp = min(nd_max, nd_start + int(n.get('pageOffset', 0) or 0))
                            n['sourcePageNumber'] = tp
                            if n.get('text'):
                                import re
                                n['text'] = re.sub(r'\[Picture Excerpt - Page -?\d+\]', f'[Picture Excerpt - Page {tp}]', n['text'])
                            if n.get('title'):
                                import re
                                n['title'] = re.sub(r'\bPAGE \d+\b', f'PAGE {tp}', n['title'])

            snap['nodes'] = active_nodes

            # Canvas edges & Workspace links
            snap['canvasEdges'] = [
                e for e in snap.get('canvasEdges', [])
                if e.get('sourceAnchorId') not in deleted_anchor_ids and e.get('targetNodeId') not in deleted_node_ids
            ]
            snap['workspaceLinks'] = [
                l for l in snap.get('workspaceLinks', [])
                if l.get('fromNodeId') not in deleted_node_ids and l.get('toNodeId') not in deleted_node_ids
            ]

            # Highlights & Strokes & Textboxes
            snap['freeformHighlights'] = [
                hl for hl in snap.get('freeformHighlights', [])
                if (lambda np: np > 0 and (hl.update({'pageNumber': np}) or True))(apply_mapping(hl.get('pageNumber')))
            ]
            snap['inkStrokes'] = [
                st for st in snap.get('inkStrokes', [])
                if (lambda np: np > 0 and (st.update({'pageNumber': np}) or True))(apply_mapping(st.get('pageNumber')))
            ]
            snap['sourceTextboxes'] = [
                tb for tb in snap.get('sourceTextboxes', [])
                if (lambda np: np > 0 and (tb.update({'pageNumber': np}) or True))(apply_mapping(tb.get('pageNumber')))
            ]
            snap['sourceBookmarks'] = [
                bm for bm in snap.get('sourceBookmarks', [])
                if (lambda np: np > 0 and (bm.update({'pageNumber': np}) or True))(apply_mapping(bm.get('pageNumber')))
            ]
            snap['pageEdits'] = [
                pe for pe in snap.get('pageEdits', [])
                if (lambda np: np > 0 and (pe.update({'pageNumber': np}) or True))(apply_mapping(pe.get('pageNumber')))
            ]

            # Viewer state
            v_state_by_doc = snap.get('viewerStateByDocument', {})
            for doc_key, v_state in v_state_by_doc.items():
                if isinstance(v_state, dict):
                    old_rotations = v_state.get('pageRotations', {})
                    new_rotations = {}
                    for p_str, rot in old_rotations.items():
                        try:
                            p_int = int(p_str)
                            np = apply_mapping(p_int)
                            if np > 0:
                                new_rotations[str(np)] = rot
                        except ValueError:
                            new_rotations[p_str] = rot
                    v_state['pageRotations'] = new_rotations

                    active_p = v_state.get('activePage')
                    np = apply_mapping(active_p)
                    if np > 0:
                        v_state['activePage'] = np

            if page_mapping_id:
                snap['appliedFilingPackMappingIds'] = [*applied_mapping_ids, page_mapping_id]

            remaining_ann = (
                len(snap.get('anchors', [])) +
                len(snap.get('excerpts', [])) +
                len(snap.get('nodes', [])) +
                len(snap.get('freeformHighlights', [])) +
                len(snap.get('inkStrokes', []))
            )
            from documents.serializers_versions import _sanitize_null_bytes
            snap = _sanitize_null_bytes(snap)
            if archived_version_created:
                next_v_num = (latest_ver.version_number or 1) + 1
                CaseDraftVersion.objects.create(
                    case_id=case_id,
                    document_identifier=doc_ident,
                    version_name="Auto-saved Draft",
                    page_count=latest_ver.page_count or 1,
                    annotation_count=remaining_ann,
                    summary=f"Working draft after document reorder/removal ({remaining_ann} annotations remaining).",
                    snapshot_data=snap,
                    is_named=False,
                    version_number=next_v_num,
                    created_by=latest_ver.created_by
                )
            else:
                latest_ver.snapshot_data = snap
                latest_ver.annotation_count = remaining_ann
                latest_ver.save(update_fields=['snapshot_data', 'annotation_count'])
        except Exception as e:
            print(f"[pdf_merger] Error migrating draft version in background: {e}")
            import traceback
            traceback.print_exc()
        finally:
            close_old_connections()

    t = threading.Thread(target=_run, daemon=True)
    t.start()


def parse_bookmark_group(raw_bg):
    """
    Parses bookmark_group into parent_key and style flags (bold, italic, underline).
    Format e.g.: parent:<doc_id>#style:bold,underline or INDEX#style:bold or NONE
    """
    raw = str(raw_bg or '').strip()
    style_part = ''
    parent_part = raw
    if '#style:' in raw:
        parent_part, style_part = raw.split('#style:', 1)
    elif '#s:' in raw:
        parent_part, style_part = raw.split('#s:', 1)

    parent_part = parent_part.strip()
    styles = [s.strip().lower() for s in style_part.split(',') if s.strip()]
    is_bold = 'bold' in styles or 'b' in styles
    is_italic = 'italic' in styles or 'i' in styles
    is_underline = 'underline' in styles or 'u' in styles

    if not parent_part or parent_part.lower() in ('none', 'no_group', 'ungrouped', 'root', 'no_subbookmark', '__none__', 'direct', 'general filings'):
        parent_key = None
    elif parent_part.startswith('📅') or parent_part.lower().startswith('date:'):
        parent_key = None
    elif parent_part.lower() in ('index', 'table of contents', 'case overview', 'overview'):
        parent_key = 'INDEX'
    elif parent_part.startswith('parent:'):
        parent_key = parent_part[7:].strip()
    else:
        parent_key = parent_part

    return parent_key, is_bold, is_italic, is_underline


def filing_bookmark_order(items):
    """Yield physical sequence, filing item and resolved parent in PDF outline insertion order."""
    aliases = {'index': 'INDEX', 'case overview': 'INDEX', 'table of contents': 'INDEX'}
    pending = list(enumerate(items, 1))
    first_pass = True
    while pending:
        deferred = []
        for index, item in pending:
            key, *_ = parse_bookmark_group(item.get('bookmark_group'))
            parent_id = aliases.get(key.lower()) if key else None
            if key and not parent_id:
                if not first_pass:
                    parent_id = next((v for k, v in aliases.items() if key.lower() in k), None)
                if not parent_id:
                    deferred.append((index, item))
                    continue
            item_id = str(item['id'])
            aliases[item_id.lower()] = item_id
            title = (item.get('title') or '').strip().lower()
            if title:
                aliases[title] = item_id
            yield index, item, parent_id
        if not first_pass and len(deferred) == len(pending):
            # Broken legacy references and cycles appear at the top level.
            for index, item in deferred:
                yield index, item, None
            break
        first_pass = False
        pending = deferred


def filing_page_order(items):
    """Lay out each bookmark's pages, then its complete subtree, in sidebar order."""
    children = {}
    for _, item, parent_id in filing_bookmark_order(items):
        item['bookmark_parent_id'] = parent_id
        children.setdefault(parent_id, []).append(item)

    # INDEX is the first (cover) bookmark and can itself have children.
    pending = list(reversed(children.get('INDEX', []) + children.get(None, [])))
    ordered = []
    while pending:
        item = pending.pop()
        ordered.append(item)
        pending.extend(reversed(children.get(str(item['id']), [])))
    return ordered


def encode_bookmark_group(parent_key, is_bold=False, is_italic=False, is_underline=False):
    """
    Encodes parent_key and style flags into bookmark_group string.
    """
    p = str(parent_key or '').strip()
    if not p or p.lower() in ('none', 'root', '__none__', ''):
        p = 'NONE'
    elif p.lower() in ('index', 'table of contents', 'overview'):
        p = 'INDEX'
    elif not p.startswith('parent:'):
        p = f"parent:{p}"

    styles = []
    if is_bold:
        styles.append('bold')
    if is_italic:
        styles.append('italic')
    if is_underline:
        styles.append('underline')

    if styles:
        return f"{p}#style:{','.join(styles)}"
    return p


def generate_merged_case_filing_pdf(case_id, user=None):
    """
    Main Compilation Function (Thread-Safe):
    Acquires a per-case lock and delegates to compilation.
    """
    with _get_case_lock(str(case_id)):
        try:
            return _generate_merged_case_filing_pdf_locked(case_id, user)
        except Exception as e:
            try:
                from cases.models import Case
                from documents.models import UserDocument
                import json
                case_obj = Case.objects.filter(id=case_id).first()
                if case_obj:
                    master_title = f"Master Case Filing Pack ({case_obj.case_title})"
                    m_doc = UserDocument.objects.filter(case_id=case_id, document_title=master_title, is_deleted=False).first()
                    if m_doc and m_doc.verification_notes:
                        p = json.loads(m_doc.verification_notes)
                        if isinstance(p, dict) and p.get('is_recompiling'):
                            p['is_recompiling'] = False
                            m_doc.verification_notes = json.dumps(p)
                            m_doc.save(update_fields=['verification_notes'])
            except Exception:
                pass
            raise e


def _generate_merged_case_filing_pdf_locked(case_id, user=None):
    from pypdf import PdfReader, PdfWriter

    case_obj = Case.objects.get(id=case_id)
    
    # 1. Fetch Filled Court Forms (exclude drafts - only finalized forms are merged into Master Pack)
    filled_forms = FilledCourtForm.objects.filter(
        case_id=case_id, is_in_filing_pack=True
    ).exclude(
        status='draft'
    ).order_by('created_at')

    # 2. Fetch Case Documents (PDFs and Evidence Photos)
    # Exclude master doc, .ltproj drafting project files, and unverified client requests (only verified documents are merged)
    documents = UserDocument.objects.filter(
        case_id=case_id,
        is_deleted=False,
        is_in_all_documents=True,
        verification_status='verified'
    ).exclude(
        document_title__icontains="Master Case Filing Pack"
    ).exclude(
        document_title__icontains=".ltproj"
    ).exclude(
        document_file__icontains=".ltproj"
    ).exclude(
        fulfills_request__status__in=['pending', 'uploaded', 'rejected']
    ).order_by('uploaded_at')

    court_form_entries = []
    for form in filled_forms:
        form_title = getattr(form.template, 'name', f"Court Form #{str(form.id)[:8]}") if getattr(form, 'template', None) else f"Court Form #{str(form.id)[:8]}"
        pdf_bytes = None
        page_count = 1
        try:
            # Standalone preview and compiled packs must render the same current
            # values/layout, never a stale saved artifact from an older renderer.
            pdf_bytes = generate_court_form_pdf(form)
            
            if pdf_bytes:
                r = PdfReader(io.BytesIO(pdf_bytes))
                page_count = len(r.pages)
        except Exception as e:
            print(f"Error processing court form {form.id}: {e}")

        f_annex = getattr(form, 'annexure', '') or ''
        if not f_annex and form.field_values and isinstance(form.field_values, dict):
            f_annex = str(form.field_values.get('annexure_no', '') or '').strip()

        if pdf_bytes:
            court_form_entries.append({
                'id': str(form.id),
                'item_type': 'court_form',
                'title': form_title,
                'type_display': 'Court Form',
                'format': 'FORM',
                'sequence': int(getattr(form, 'custom_sequence', 0) or 0),
                'annexure': f_annex,
                'document_date': form.document_date.isoformat() if getattr(form, 'document_date', None) else '',
                'bookmark_group': getattr(form, 'bookmark_group', '') or '',
                'created_sort_key': form.created_at.isoformat() if hasattr(form, 'created_at') and form.created_at else '',
                'date': form.created_at.strftime('%Y-%m-%d') if hasattr(form, 'created_at') and form.created_at else 'N/A',
                'pdf_bytes': pdf_bytes,
                'page_count': page_count
            })

    document_entries = []
    for doc in documents:
        file_ext = os.path.splitext(doc.document_file.name)[1].lower() if doc.document_file else ''
        item_type = 'PDF'
        if file_ext in ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']:
            item_type = 'PHOTO'
        elif file_ext in ['.doc', '.docx', '.txt']:
            item_type = 'DOC'
        elif file_ext:
            item_type = file_ext.replace('.', '').upper()
        else:
            item_type = 'FILE'

        pdf_bytes = None
        page_count = 1
        try:
            if doc.document_file:
                doc.document_file.open('rb')
                raw_bytes = doc.document_file.read()
                doc.document_file.close()

                if file_ext in ['.pdf']:
                    pdf_bytes = raw_bytes
                elif file_ext in ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']:
                    pdf_bytes = convert_image_to_pdf_bytes(raw_bytes)
                else:
                    pdf_bytes = generate_attachment_placeholder_pdf(doc)

            if not pdf_bytes:
                pdf_bytes = generate_attachment_placeholder_pdf(doc)

            if pdf_bytes:
                r = PdfReader(io.BytesIO(pdf_bytes))
                page_count = len(r.pages)
        except Exception as e:
            print(f"Error processing document {doc.id}: {e}")
            pdf_bytes = generate_attachment_placeholder_pdf(doc)
            page_count = 1

        if pdf_bytes:
            document_entries.append({
                'id': str(doc.id),
                'item_type': 'document',
                'title': doc.document_title,
                'type_display': doc.get_document_type_display() if hasattr(doc, 'get_document_type_display') else doc.document_type,
                'format': item_type,
                'sequence': int(getattr(doc, 'custom_sequence', 0) or 0),
                'annexure': getattr(doc, 'annexure', '') or '',
                'document_date': doc.document_date.isoformat() if getattr(doc, 'document_date', None) else '',
                'bookmark_group': getattr(doc, 'bookmark_group', '') or '',
                'created_sort_key': doc.uploaded_at.isoformat() if doc.uploaded_at else '',
                'date': doc.uploaded_at.strftime('%Y-%m-%d') if doc.uploaded_at else 'N/A',
                'pdf_bytes': pdf_bytes,
                'page_count': page_count
            })

    # Sort all items by custom sequence if specified, else fallback to creation time
    all_raw_items = court_form_entries + document_entries
    
    # Check if any custom sequence exists (> 0)
    has_custom_ordering = any(int(item.get('sequence', 0) or 0) > 0 for item in all_raw_items)
    
    if has_custom_ordering:
        summary_list = sorted(
            all_raw_items,
            key=lambda x: (
                int(x.get('sequence') or 0) if int(x.get('sequence') or 0) > 0 else 999990,
                x.get('created_sort_key', '')
            )
        )
    else:
        # Default order: Court Forms first, then Evidence Documents
        summary_list = court_form_entries + document_entries

    summary_list = filing_page_order(summary_list)

    # Dynamic 2-Pass Cover & Table of Contents Calculation:
    # Pass 1: Estimate cover page count based on items
    total_items = len(summary_list)
    cover_page_count = 1 if total_items <= 10 else (2 if total_items <= 25 else 3)

    current_page_counter = cover_page_count + 1
    for item in summary_list:
        item['start_page'] = current_page_counter
        current_page_counter += item['page_count']

    cover_pdf_bytes = generate_cover_and_index_pdf(case_obj, summary_list)
    actual_cover_pages = len(PdfReader(io.BytesIO(cover_pdf_bytes)).pages)

    # Pass 2: If actual cover pages differ, re-index and re-generate cover so
    # the printed Table of Contents matches physical pages with 100% precision.
    if actual_cover_pages != cover_page_count:
        cover_page_count = actual_cover_pages
        current_page_counter = cover_page_count + 1
        for item in summary_list:
            item['start_page'] = current_page_counter
            current_page_counter += item['page_count']
        cover_pdf_bytes = generate_cover_and_index_pdf(case_obj, summary_list)

    # Use PyPDF Writer to assemble final PDF with rich, synchronized bookmarks
    writer = PdfWriter()
    
    # Enable automatic Bookmarks/Outlines panel opening in all PDF viewers
    writer.page_mode = "/UseOutlines"
    
    # 1. Append Cover Page & Table of Contents (INDEX)
    cover_reader = PdfReader(io.BytesIO(cover_pdf_bytes))
    writer.append(cover_reader, import_outline=False)
    index_outline = writer.add_outline_item("INDEX", writer.pages[0], is_open=True)

    # 2. Append All Items and Build Document-to-Document Bookmark Tree (No artificial folders)
    def format_bookmark_title(idx, title, annexure):
        import re
        t_str = str(title or '').strip()
        a_str = str(annexure or '').strip()

        # Clean title capitalization if user wrote "annexure 1"
        if t_str.lower().startswith('annexure '):
            t_str = 'Annexure ' + t_str[9:]
        elif t_str.lower().startswith('annex '):
            t_str = 'Annex ' + t_str[6:]

        # Clean any redundant "[Annexure ...]" or "Annexure: ..." if accidentally embedded
        clean_annex = re.sub(r'^(?:\[\s*annexure\s*:?\s*|annexure\s*:?\s*)', '', a_str, flags=re.IGNORECASE).rstrip(']').strip()

        if clean_annex:
            content = f"{t_str} [{clean_annex}]"
        else:
            content = t_str

        # If already starts with a number like "1.", don't duplicate
        if re.match(r'^\d+\.', content):
            return content
        return f"{idx}. {content}"

    # Append all item PDFs first to establish final physical page indices
    for item in summary_list:
        try:
            from .pdf_paper import a4_pdf
            reader = PdfReader(io.BytesIO(a4_pdf(item['pdf_bytes'])))
            item['actual_start_page'] = len(writer.pages)
            writer.append(reader, import_outline=False)
        except Exception as e:
            print(f"Error appending item {item.get('title')}: {e}")
            item['actual_start_page'] = max(0, len(writer.pages) - 1)

    outlines = {'INDEX': index_outline}
    for idx, item in enumerate(summary_list, 1):
        _, bold, italic, _ = parse_bookmark_group(item.get('bookmark_group'))
        page = min(item['actual_start_page'], len(writer.pages) - 1)
        title = format_bookmark_title(idx, item.get('title'), item.get('annexure'))
        outlines[str(item['id'])] = writer.add_outline_item(
            title, writer.pages[page], parent=outlines.get(item['bookmark_parent_id']),
            is_open=True, bold=bold, italic=italic,
        )

    # 4. Stamp Running Continuous Page Numbers on ALL pages (Page X of Total)
    total_compiled_pages = len(writer.pages)
    short_case = (case_obj.case_title[:40] + '...') if len(case_obj.case_title) > 40 else case_obj.case_title
    try:
        stamp_packet = io.BytesIO()
        first_page = writer.pages[0]
        init_w = float(first_page.mediabox.width)
        init_h = float(first_page.mediabox.height)
        stamp_canvas = canvas.Canvas(stamp_packet, pagesize=(init_w, init_h))

        for i, page in enumerate(writer.pages, 1):
            pw = float(page.mediabox.width)
            ph = float(page.mediabox.height)
            stamp_canvas.setPageSize((pw, ph))

            # Semi-transparent white pill backdrop to ensure 100% legibility on any document scan
            stamp_canvas.setFillColor(colors.HexColor('#FFFFFF'))
            stamp_canvas.setFillAlpha(0.92)
            stamp_canvas.roundRect(24, 8, pw - 48, 22, 4, fill=1, stroke=0)

            stamp_canvas.setFillAlpha(1.0)
            # Thin divider line above footer
            stamp_canvas.setStrokeColor(colors.HexColor('#CBD5E1'))
            stamp_canvas.setLineWidth(0.5)
            stamp_canvas.line(30, 26, pw - 30, 26)

            # Left: Case Filing Pack title
            stamp_canvas.setFont('Helvetica', 7.5)
            stamp_canvas.setFillColor(colors.HexColor('#475569'))
            stamp_canvas.drawString(32, 13, f"CASE FILING PACK • {short_case.upper()}")

            # Right: Page X of Total
            stamp_canvas.setFont('Helvetica-Bold', 8.5)
            stamp_canvas.setFillColor(colors.HexColor('#0F172A'))
            stamp_canvas.drawRightString(pw - 32, 13, f"Page {i} of {total_compiled_pages}")

            stamp_canvas.showPage()

        stamp_canvas.save()
        stamp_packet.seek(0)

        stamp_reader = PdfReader(stamp_packet)
        for i, page in enumerate(writer.pages):
            page.merge_page(stamp_reader.pages[i])
    except Exception as stamp_err:
        print(f"Error stamping pages: {stamp_err}")

    # Write merged result to buffer
    output_buffer = io.BytesIO()
    writer.write(output_buffer)
    writer.close()
    output_buffer.seek(0)
    merged_bytes = output_buffer.getvalue()

    # Save as a UserDocument in case documents
    filename = f"Master_Filing_Pack_{case_obj.case_number or case_id[:8]}.pdf"
    master_title = f"Master Case Filing Pack ({case_obj.case_title})"

    # Build structured filing pack manifest for document-aware annotation remapping
    manifest = [
        {
            'id': str(item['id']),
            'title': item['title'],
            'item_type': item['item_type'],
            'start_page': item['start_page'],
            'page_count': item['page_count'],
            'end_page': item['start_page'] + item['page_count'] - 1
        }
        for item in summary_list
    ]
    existing_master = UserDocument.objects.filter(
        case_id=case_id,
        document_title=master_title,
        is_deleted=False
    ).first()

    old_manifest = []
    last_mapping = None
    last_mapping_id = None
    if existing_master and existing_master.verification_notes:
        try:
            parsed = json.loads(existing_master.verification_notes)
            if isinstance(parsed, dict):
                old_manifest = parsed.get('manifest_json', parsed.get('manifest', []))
                last_mapping = parsed.get('last_page_mapping')
                last_mapping_id = parsed.get('last_page_mapping_id')
            elif isinstance(parsed, list):
                old_manifest = parsed
        except Exception:
            pass

    # Check if all previous files were deleted and replaced
    all_files_replaced = bool(old_manifest and manifest and check_all_files_replaced(old_manifest, manifest))

    # Authoritative page remapping computation:
    # If old_manifest exists and differs from the newly compiled physical manifest:
    # - If files were reordered or updated, migrate server draft versions to new pages.
    # - If all files were replaced, do NOT overwrite draft version pages to -1.
    #   Instead, archive the latest draft version as a named milestone snapshot!
    if old_manifest and manifest and old_manifest != manifest:
        if all_files_replaced:
            try:
                from documents.models_versions import CaseDraftVersion
                doc_ident = f"doc-master-{case_id}"
                latest_version = CaseDraftVersion.objects.filter(
                    case_id=case_id,
                    document_identifier=doc_ident
                ).order_by('-version_number').first()
                if latest_version and latest_version.annotation_count > 0 and not latest_version.is_named:
                    latest_version.is_named = True
                    latest_version.version_name = f"Archived: Previous Case Files ({latest_version.annotation_count} annotations)"
                    latest_version.summary = f"Archived before all case documents were replaced with new files."
                    latest_version.save(update_fields=['is_named', 'version_name', 'summary'])
            except Exception as arch_err:
                print(f"Error archiving draft version on file replacement: {arch_err}")
        else:
            computed_mapping = compute_filing_pack_page_mapping(old_manifest, manifest)
            if computed_mapping:
                last_mapping = computed_mapping
                last_mapping_id = str(uuid.uuid4())
                migrate_draft_versions_background(case_id, last_mapping, last_mapping_id, old_manifest=old_manifest, new_manifest=manifest)

    notes_dict = {
        'manifest': manifest,
        'manifest_json': manifest,
        'last_page_mapping': last_mapping,
        'last_page_mapping_id': last_mapping_id,
        'all_files_replaced': all_files_replaced,
        'is_recompiling': False,
    }
    manifest_json = json.dumps(notes_dict)

    # Update existing or create new master document
    uploader = user or case_obj.assigned_advocate or case_obj.solo_advocate
    master_doc, created = UserDocument.objects.update_or_create(
        case_id=case_id,
        document_title=master_title,
        defaults={
            'document_type': 'drafting',
            'document_category': 'case_filing_pack',
            'uploaded_by': uploader,
            'verification_status': 'verified',
            'verification_notes': manifest_json,
            'is_in_all_documents': True,
            'is_in_other_documents': False,
            'is_deleted': False,
            'description': f"Compiled Master PDF filing pack containing {len(summary_list)} case documents and photos with auto-bookmarks."
        }
    )
    
    # Capture previous file name BEFORE overwriting with the newly compiled PDF
    previous_master_file_name = (
        master_doc.document_file.name if master_doc.document_file else ''
    ) or (
        existing_master.document_file.name
        if existing_master and existing_master.document_file
        else ''
    )

    # Save content file
    master_doc.document_file.save(filename, ContentFile(merged_bytes), save=True)

    # Keep any active Master Case Filing Pack share attached to the new PDF file
    # so existing recipients, permissions, comments, and workspace annotations
    # stay synchronized without requiring the owner to click Share again.
    _sync_master_pack_shares(
        case_id=case_id,
        doc_ident=f"doc-master-{case_id}",
        master_title=master_title,
        previous_file_name=previous_master_file_name,
        new_file_name=master_doc.document_file.name,
        actor=user,
        page_mapping=last_mapping if (last_mapping and not all_files_replaced) else None,
        new_manifest=manifest if not all_files_replaced else None,
    )

    # Ensure no other duplicate master filing pack records remain for this case
    UserDocument.objects.filter(
        case_id=case_id,
        document_title__icontains="Master Case Filing Pack"
    ).exclude(id=master_doc.id).delete()

    return master_doc


def _remap_share_pages(snapshot, annotations, page_mapping):
    """Remap moved page numbers in a shared workspace without dropping items."""
    import copy

    def remap_int(value):
        if isinstance(value, int) and not isinstance(value, bool):
            mapped = page_mapping.get(str(value))
            if isinstance(mapped, int) and not isinstance(mapped, bool) and mapped > 0:
                return mapped
        return value

    def remap_picture_label(text, old_p, new_p):
        if isinstance(text, str) and old_p != new_p:
            return re.sub(rf'\[Picture Excerpt - Page {old_p}\]', f'[Picture Excerpt - Page {new_p}]', text)
        return text

    new_snapshot = copy.deepcopy(snapshot) if isinstance(snapshot, dict) else {}
    new_annotations = copy.deepcopy(annotations) if isinstance(annotations, list) else []
    changed = False

    for key in ('anchors', 'excerpts', 'textHighlights', 'freeformHighlights', 'inkStrokes', 'sourceTextboxes', 'sourceBookmarks', 'bookmarks', 'pageEdits'):
        items = new_snapshot.get(key)
        if isinstance(items, list):
            for item in items:
                if isinstance(item, dict) and 'pageNumber' in item:
                    old_p = item['pageNumber']
                    new_p = remap_int(old_p)
                    if new_p != old_p:
                        item['pageNumber'] = new_p
                        if 'textQuote' in item:
                            item['textQuote'] = remap_picture_label(item['textQuote'], old_p, new_p)
                        if 'extractedText' in item:
                            item['extractedText'] = remap_picture_label(item['extractedText'], old_p, new_p)
                        changed = True

    nodes = new_snapshot.get('nodes')
    if isinstance(nodes, list):
        for node in nodes:
            if isinstance(node, dict) and 'sourcePageNumber' in node:
                old_p = node['sourcePageNumber']
                new_p = remap_int(old_p)
                if new_p != old_p:
                    node['sourcePageNumber'] = new_p
                    if isinstance(node.get('title'), str):
                        node['title'] = re.sub(rf'\bPAGE {old_p}\b', f'PAGE {new_p}', node['title'])
                    if 'text' in node:
                        node['text'] = remap_picture_label(node['text'], old_p, new_p)
                    changed = True

    viewer_states = new_snapshot.get('viewerStateByDocument')
    if isinstance(viewer_states, dict):
        for v_state in viewer_states.values():
            if not isinstance(v_state, dict):
                continue
            if 'activePage' in v_state:
                old_p = v_state['activePage']
                new_p = remap_int(old_p)
                if new_p != old_p:
                    v_state['activePage'] = new_p
                    changed = True
            rotations = v_state.get('pageRotations')
            if isinstance(rotations, dict):
                new_rotations = {}
                for p_str, rot in rotations.items():
                    try:
                        p_int = int(p_str)
                        new_key = str(remap_int(p_int))
                        if new_key != p_str:
                            changed = True
                        new_rotations[new_key] = rot
                    except ValueError:
                        new_rotations[p_str] = rot
                v_state['pageRotations'] = new_rotations

    for ann in new_annotations:
        if isinstance(ann, dict) and 'page' in ann:
            old_p = ann['page']
            new_p = remap_int(old_p)
            if new_p != old_p:
                ann['page'] = new_p
                changed = True

    return new_snapshot, new_annotations, changed


def _align_share_with_manifest(snapshot, annotations, new_manifest=None, fallback_mapping=None):
    """Align a share's snapshot/annotations to new_manifest using its own stored manifest first."""
    import copy

    share_manifest = snapshot.get('currentFilingPackManifest') if isinstance(snapshot, dict) else None
    effective_mapping = None
    manifest_changed = False
    if (
        isinstance(new_manifest, list) and new_manifest
        and isinstance(share_manifest, list) and share_manifest
        and share_manifest != new_manifest
        and not check_all_files_replaced(share_manifest, new_manifest)
    ):
        effective_mapping = compute_filing_pack_page_mapping(share_manifest, new_manifest)
        manifest_changed = True
    elif fallback_mapping:
        effective_mapping = fallback_mapping
        if isinstance(new_manifest, list) and new_manifest and share_manifest != new_manifest:
            manifest_changed = True

    if effective_mapping:
        new_snapshot, new_annotations, remapped = _remap_share_pages(snapshot, annotations, effective_mapping)
    else:
        new_snapshot = copy.deepcopy(snapshot) if isinstance(snapshot, dict) else {}
        new_annotations = copy.deepcopy(annotations) if isinstance(annotations, list) else []
        remapped = False

    if manifest_changed and isinstance(new_manifest, list) and new_manifest:
        new_snapshot['currentFilingPackManifest'] = copy.deepcopy(new_manifest)

    return new_snapshot, new_annotations, remapped, manifest_changed


def _load_master_pack_manifest(case_id):
    master = UserDocument.objects.filter(
        case_id=case_id,
        is_deleted=False,
        document_title__icontains="Master Case Filing Pack",
    ).order_by('-updated_at').first()
    if not master:
        return None, None
    manifest = None
    if master.verification_notes:
        try:
            parsed = json.loads(master.verification_notes)
            if isinstance(parsed, dict):
                manifest = parsed.get('manifest_json') or parsed.get('manifest')
            elif isinstance(parsed, list):
                manifest = parsed
        except Exception:
            manifest = None
    return master, manifest if isinstance(manifest, list) else None


def reconcile_master_pack_share(share, actor=None):
    """Ensure a doc-master share matches the live Master Case Filing Pack file and manifest."""
    if share.document_identifier != f"doc-master-{share.case_id}":
        return False
    master, master_manifest = _load_master_pack_manifest(share.case_id)
    if not master or not master.document_file:
        return False
    from documents.shared_versions import baseline, record

    new_file_name = master.document_file.name
    new_snapshot, new_annotations, remapped, manifest_changed = _align_share_with_manifest(
        share.workspace_snapshot, share.annotations, new_manifest=master_manifest
    )
    file_changed = share.file_name != new_file_name
    if not (file_changed or remapped or manifest_changed):
        return False

    baseline(share)
    update_fields = ['revision', 'updated_at']
    if file_changed:
        share.file_name = new_file_name
        share.document_title = master.document_title
        update_fields.extend(['file_name', 'document_title'])
    if remapped or manifest_changed:
        share.workspace_snapshot = new_snapshot
        update_fields.append('workspace_snapshot')
    if remapped:
        share.annotations = new_annotations
        update_fields.append('annotations')
    share.revision += 1
    share.save(update_fields=update_fields)
    record(share, actor or share.shared_by, kind='edit')
    return True


def _sync_master_pack_shares(case_id, doc_ident, master_title, previous_file_name, new_file_name, actor=None, page_mapping=None, new_manifest=None):
    if not new_file_name:
        return
    from django.db import transaction
    from documents.models_annotation_shares import PdfAnnotationShare
    from documents.shared_versions import baseline, record

    with transaction.atomic():
        base_qs = PdfAnnotationShare.objects.select_for_update().filter(
            case_id=case_id,
            document_identifier=doc_ident,
        )
        target_shares = list(base_qs.filter(file_name=previous_file_name)) if previous_file_name else []
        if not target_shares and previous_file_name:
            # Heal the latest authorized master-pack share if a prior recompile
            # happened before file_name synchronization existed.
            latest = base_qs.filter(case_access_authorized=True).order_by('-updated_at', '-created_at').first()
            if latest:
                target_shares = [latest]
        if not target_shares and previous_file_name == new_file_name:
            target_shares = list(base_qs.filter(file_name=new_file_name))

        for share in target_shares:
            new_snapshot, new_annotations, remapped, manifest_changed = _align_share_with_manifest(
                share.workspace_snapshot, share.annotations,
                new_manifest=new_manifest, fallback_mapping=page_mapping,
            )
            file_changed = share.file_name != new_file_name
            if not (file_changed or remapped or manifest_changed):
                continue
            baseline(share)
            update_fields = ['revision', 'updated_at']
            if file_changed:
                share.file_name = new_file_name
                share.document_title = master_title
                update_fields.extend(['file_name', 'document_title'])
            if remapped or manifest_changed:
                share.workspace_snapshot = new_snapshot
                update_fields.append('workspace_snapshot')
            if remapped:
                share.annotations = new_annotations
                update_fields.append('annotations')
            share.revision += 1
            share.save(update_fields=update_fields)
            record(share, actor or share.shared_by, kind='edit')


def trigger_auto_recompile_master_pack(case_id, user=None):
    """
    Triggers automatic background recompilation of the Master Case Filing Pack PDF
    whenever case documents or court forms are added, modified, moved, or deleted.
    """
    if not case_id:
        return
    import threading
    from django.db import close_old_connections

    def _run():
        close_old_connections()
        try:
            generate_merged_case_filing_pdf(str(case_id), user)
        except Exception as e:
            print(f"[AutoRecompile] Error compiling Master PDF for case {case_id}: {e}")
        finally:
            close_old_connections()
    
    t = threading.Thread(target=_run)
    t.daemon = True
    t.start()

