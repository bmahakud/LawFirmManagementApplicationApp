"""Generate the AntLegal login-page feature review as a styled Word document."""

from datetime import datetime
from pathlib import Path
import re

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Inches, Pt, RGBColor
from lxml import html


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "AntLegal_Login_Page_Feature_Review.html"
OUTPUT = ROOT / "AntLegal_Login_Page_Detailed_Feature_List.docx"

NAVY = "0E2340"
DEEP_NAVY = "0A1629"
GOLD = "C9A96E"
PALE_GOLD = "F5F1E9"
PALE_BLUE = "EEF4FA"
PALE_ORANGE = "FFF4ED"
LIGHT_GREY = "F8FAFC"
MID_GREY = "CFD6DF"
TEXT = "172033"
MUTED = "536071"
WHITE = "FFFFFF"


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def shade_cell(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    existing = tc_pr.find(qn("w:shd"))
    if existing is not None:
        tc_pr.remove(existing)
    tc_pr.append(parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill}"/>'))


def set_cell_margins(cell, top=100, start=110, bottom=100, end=110) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{margin}"))
        if node is None:
            node = OxmlElement(f"w:{margin}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_cell_border(cell, *, left_color=None, left_size=20) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    if left_color:
        left = OxmlElement("w:left")
        left.set(qn("w:val"), "single")
        left.set(qn("w:sz"), str(left_size))
        left.set(qn("w:color"), left_color)
        borders.append(left)


def set_repeat_table_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_run_font(run, size=9, color=TEXT, bold=None, italic=None, name="Arial") -> None:
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def add_inline(paragraph, element, inherited_bold=False, inherited_italic=False, inherited_color=TEXT) -> None:
    tag = element.tag.lower() if isinstance(element.tag, str) else ""
    bold = inherited_bold or tag in {"strong", "b"}
    italic = inherited_italic or tag in {"em", "i"}
    color = inherited_color
    classes = (element.get("class") or "").split()
    if "gold" in classes:
        color = "E0BF80"

    if element.text:
        run = paragraph.add_run(element.text)
        set_run_font(run, size=10.2, color=color, bold=bold, italic=italic)

    for child in element:
        if isinstance(child.tag, str) and child.tag.lower() == "br":
            paragraph.add_run().add_break()
        else:
            add_inline(paragraph, child, bold, italic, color)
        if child.tail:
            run = paragraph.add_run(child.tail)
            set_run_font(run, size=10.2, color=color, bold=bold, italic=italic)


def add_text_paragraph(document, element, style=None, color=TEXT, size=10.2, space_after=5) -> None:
    paragraph = document.add_paragraph(style=style)
    add_inline(paragraph, element, inherited_color=color)
    paragraph.paragraph_format.space_after = Pt(space_after)
    paragraph.paragraph_format.line_spacing = 1.12
    for run in paragraph.runs:
        run.font.size = Pt(size)


def add_callout(document, element, fill, border_color) -> None:
    table = document.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    cell = table.cell(0, 0)
    shade_cell(cell, fill)
    set_cell_border(cell, left_color=border_color, left_size=28)
    set_cell_margins(cell, top=130, start=170, bottom=130, end=150)
    paragraph = cell.paragraphs[0]
    add_inline(paragraph, element)
    paragraph.paragraph_format.space_after = Pt(0)
    for run in paragraph.runs:
        run.font.size = Pt(9.4)
    document.add_paragraph().paragraph_format.space_after = Pt(0)


def add_table(document, element) -> None:
    rows = element.xpath("./tr | ./thead/tr | ./tbody/tr")
    if not rows:
        return
    col_count = max(len(row.xpath("./th | ./td")) for row in rows)
    table = document.add_table(rows=len(rows), cols=col_count)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    classes = (element.get("class") or "").split()

    for r_idx, source_row in enumerate(rows):
        source_cells = source_row.xpath("./th | ./td")
        for c_idx, source_cell in enumerate(source_cells):
            cell = table.cell(r_idx, c_idx)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            set_cell_margins(cell)
            paragraph = cell.paragraphs[0]
            value = clean_text(" ".join(source_cell.itertext()))
            run = paragraph.add_run(value)
            set_run_font(run, size=8.2)
            paragraph.paragraph_format.space_after = Pt(0)
            paragraph.paragraph_format.line_spacing = 1.05

            if "layout" in classes:
                td_classes = (source_cell.get("class") or "").split()
                if "left" in td_classes:
                    shade_cell(cell, "102946")
                    for item in paragraph.runs:
                        item.font.color.rgb = RGBColor.from_string(WHITE)
                    paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
                else:
                    shade_cell(cell, "F3F5F7")
                set_cell_margins(cell, top=280, start=220, bottom=280, end=220)
            elif r_idx == 0 and source_cell.tag.lower() == "th":
                shade_cell(cell, NAVY)
                for item in paragraph.runs:
                    item.font.color.rgb = RGBColor.from_string(WHITE)
                    item.bold = True
            elif r_idx % 2 == 1:
                shade_cell(cell, LIGHT_GREY)

        if r_idx == 0 and "layout" not in classes:
            set_repeat_table_header(table.rows[r_idx])

    document.add_paragraph().paragraph_format.space_after = Pt(0)


def add_cover(document, element) -> None:
    table = document.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    cell = table.cell(0, 0)
    shade_cell(cell, NAVY)
    set_cell_margins(cell, top=520, start=500, bottom=500, end=500)

    for paragraph in list(cell.paragraphs):
        paragraph._element.getparent().remove(paragraph._element)

    eyebrow = cell.add_paragraph()
    eyebrow_run = eyebrow.add_run("ANTLEGAL · LAW FIRM MANAGEMENT APPLICATION")
    set_run_font(eyebrow_run, size=9, color="E0BF80", bold=True)
    eyebrow.paragraph_format.space_after = Pt(28)

    title = cell.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.LEFT
    for text, color in (
        ("Login Page\n", WHITE),
        ("Detailed Feature List\n", "E0BF80"),
        ("& Functional Review", WHITE),
    ):
        run = title.add_run(text)
        set_run_font(run, size=29, color=color, bold=True, name="Georgia")
    title.paragraph_format.space_after = Pt(16)

    subtitle = cell.add_paragraph()
    subtitle_text = clean_text(element.xpath("string(./p[contains(@class,'subtitle')])"))
    run = subtitle.add_run(subtitle_text)
    set_run_font(run, size=13, color="E7EDF5")
    subtitle.paragraph_format.space_after = Pt(48)

    meta = element.xpath("./div[contains(@class,'meta')]")
    if meta:
        for source_p in meta[0].xpath("./p"):
            p = cell.add_paragraph()
            add_inline(p, source_p, inherited_color="D7DFEB")
            for item in p.runs:
                item.font.size = Pt(9)
                item.font.color.rgb = RGBColor.from_string("D7DFEB")
            p.paragraph_format.space_after = Pt(5)


def add_footer(section) -> None:
    footer = section.footer
    paragraph = footer.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("AntLegal · Login Page Feature Review   |   ")
    set_run_font(run, size=8, color=MUTED)
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    paragraph._p.append(field)


def configure_document(document) -> None:
    section = document.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(1.65)
    section.bottom_margin = Cm(1.55)
    section.left_margin = Cm(1.7)
    section.right_margin = Cm(1.7)
    add_footer(section)

    normal = document.styles["Normal"]
    normal.font.name = "Arial"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    normal.font.size = Pt(10.2)
    normal.font.color.rgb = RGBColor.from_string(TEXT)

    heading1 = document.styles["Heading 1"]
    heading1.font.name = "Georgia"
    heading1._element.rPr.rFonts.set(qn("w:eastAsia"), "Georgia")
    heading1.font.size = Pt(19)
    heading1.font.bold = True
    heading1.font.color.rgb = RGBColor.from_string(NAVY)
    heading1.paragraph_format.space_before = Pt(12)
    heading1.paragraph_format.space_after = Pt(7)
    heading1.paragraph_format.keep_with_next = True

    heading2 = document.styles["Heading 2"]
    heading2.font.name = "Arial"
    heading2._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    heading2.font.size = Pt(12.5)
    heading2.font.bold = True
    heading2.font.color.rgb = RGBColor.from_string(NAVY)
    heading2.paragraph_format.space_before = Pt(9)
    heading2.paragraph_format.space_after = Pt(4)
    heading2.paragraph_format.keep_with_next = True


def build_document() -> None:
    source_tree = html.fromstring(SOURCE.read_text(encoding="utf-8"))
    body = source_tree.xpath("//body")[0]

    document = Document()
    configure_document(document)
    document.core_properties.title = "AntLegal Login Page — Detailed Feature List and Functional Review"
    document.core_properties.subject = "AntLegal login-page product and QA feature reference"
    document.core_properties.author = "AntLegal Product Review"
    document.core_properties.keywords = "AntLegal, login, authentication, OTP, law firm management"
    document.core_properties.comments = "Generated from reviewed AntLegal frontend and backend behavior."

    for element in body:
        if not isinstance(element.tag, str):
            continue
        tag = element.tag.lower()
        classes = (element.get("class") or "").split()

        if tag == "div" and "cover" in classes:
            add_cover(document, element)
        elif tag == "div" and "pagebreak" in classes:
            document.add_page_break()
        elif tag == "h2":
            add_text_paragraph(document, element, style="Heading 1", size=19, space_after=7)
        elif tag == "h3":
            add_text_paragraph(document, element, style="Heading 2", size=12.5, space_after=4)
        elif tag == "p":
            if "caption" in classes:
                add_text_paragraph(document, element, color=MUTED, size=8.2, space_after=6)
                document.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
                for run in document.paragraphs[-1].runs:
                    run.italic = True
            elif "small" in classes:
                add_text_paragraph(document, element, color=MUTED, size=8.2, space_after=3)
            else:
                add_text_paragraph(document, element)
        elif tag in {"ul", "ol"}:
            style = "List Bullet" if tag == "ul" else "List Number"
            for item in element.xpath("./li"):
                add_text_paragraph(document, item, style=style, size=9.8, space_after=2)
        elif tag == "table":
            add_table(document, element)
        elif tag == "div" and "callout" in classes:
            add_callout(document, element, PALE_GOLD, GOLD)
        elif tag == "div" and "note" in classes:
            add_callout(document, element, PALE_BLUE, "315B86")
        elif tag == "div" and "warning" in classes:
            add_callout(document, element, PALE_ORANGE, "C05B2C")

    document.save(OUTPUT)


if __name__ == "__main__":
    build_document()
    print(OUTPUT)
