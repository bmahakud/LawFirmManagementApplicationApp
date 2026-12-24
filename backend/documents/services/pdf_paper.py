"""A4 copies of PDF pages; source uploads are never overwritten."""
from io import BytesIO
from pypdf import PdfReader, PdfWriter, Transformation
from reportlab.lib.pagesizes import A4


def a4_pdf(pdf_bytes):
    reader = PdfReader(BytesIO(pdf_bytes))
    writer = PdfWriter()
    width, height = A4
    for page in reader.pages:
        if page.rotation:
            page.transfer_rotation_to_content()
        box = page.cropbox
        scale = min(width / float(box.width), height / float(box.height))
        x = (width - float(box.width) * scale) / 2
        y = (height - float(box.height) * scale) / 2
        transform = Transformation().translate(-float(box.left), -float(box.bottom)).scale(scale).translate(x, y)
        sheet = writer.add_blank_page(width, height)
        sheet.merge_transformed_page(page, transform)
    result = BytesIO()
    writer.write(result)
    return result.getvalue()
