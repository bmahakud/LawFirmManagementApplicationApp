"""Create a simple feature list explaining the AntLegal and DocuMind integration."""

from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


OUTPUT = Path(__file__).resolve().parent / "AntLegal_DocuMind_Integration_Feature_List.docx"
BLUE = "1F4E79"
TEXT = "111827"


FEATURES = [
    ("AntLegal and DocuMind Integration", [
        "AntLegal manages the law firm, users, clients, cases and case documents.",
        "DocuMind provides the document reading, annotation and visual mindmap workspace.",
        "DocuMind opens inside the AntLegal case workspace for the selected case.",
        "The selected AntLegal case ID is automatically passed to DocuMind.",
    ]),
    ("Case Document Connection", [
        "AntLegal sends the case documents to the DocuMind document library.",
        "DocuMind displays the Master PDF and the other documents of the selected case.",
        "Users can open a case document in DocuMind directly from AntLegal.",
        "New or updated case documents are detected and synchronized with DocuMind.",
    ]),
    ("Master Case Filing Pack", [
        "AntLegal can combine PDFs, photographs and court forms into one Master Case Filing PDF.",
        "The generated Master PDF is automatically available inside DocuMind.",
        "DocuMind displays the filing-pack page structure and bookmarks.",
        "Users can review the complete case filing pack without leaving the case workspace.",
    ]),
    ("Document Review in DocuMind", [
        "Users can read and navigate case PDF documents.",
        "Users can select important text from a case document.",
        "Users can create excerpts, comments, bookmarks, tags and highlights.",
        "Users can draw, underline and add freeform highlights to document pages.",
        "Each annotation remains connected to its original document page.",
    ]),
    ("Case Mindmap Workspace", [
        "Selected document information can be added as cards in the mindmap workspace.",
        "Users can create excerpt cards, comment cards, picture excerpts and text notes.",
        "Users can arrange, resize, colour and connect mindmap cards.",
        "Users can jump from a mindmap card to the original location in the case document.",
        "Users can visually connect evidence and legal ideas from different case documents.",
    ]),
    ("Case Filing Pack Updates", [
        "AntLegal notifies DocuMind when the filing pack is reordered or recompiled.",
        "DocuMind refreshes the Master PDF when a newer filing pack is available.",
        "Existing annotations are remapped to the updated filing-pack pages when possible.",
        "The previous workspace can be archived in Version History before major filing-pack changes.",
    ]),
    ("Version History", [
        "DocuMind can request saved draft versions from AntLegal.",
        "Users can save an important workspace stage as a named version or milestone.",
        "Users can preview, rename, restore or delete a saved version.",
        "AntLegal stores connected draft-version records for the case.",
        "Users can return to an earlier document and mindmap state when required.",
    ]),
    ("Shared Drafts", [
        "Users can share DocuMind annotations and the mindmap workspace from AntLegal.",
        "The shared draft includes the document, annotations and workspace snapshot.",
        "The recipient can open the shared draft from the AntLegal Shared Drafts section.",
        "Shared access can be view-only, comment access or editable access.",
        "The sender can manage the shared draft and its recipients.",
    ]),
    ("Review Comments", [
        "Reviewers can add comments to selected PDF text.",
        "Reviewers can add comments to DocuMind workspace cards.",
        "Users can view the number of comments connected to an annotation or mindmap block.",
        "Review comments remain connected with the shared AntLegal draft.",
    ]),
    ("Live Shared Workspace Updates", [
        "DocuMind can send updated annotations and workspace information back to AntLegal.",
        "AntLegal stores the latest shared-workspace snapshot and revision.",
        "DocuMind can pull the latest shared revision when the draft is opened again.",
        "This keeps the AntLegal shared draft and DocuMind workspace synchronized.",
    ]),
    ("Excerpt Image Storage", [
        "Picture excerpts created in DocuMind can be uploaded through AntLegal.",
        "The uploaded image remains connected with the case and DocuMind workspace.",
        "Users can use visual evidence from PDF pages inside the mindmap.",
    ]),
    ("Deleted Case Documents", [
        "DocuMind can display case documents deleted from AntLegal.",
        "Users can preview a deleted case document from Version History.",
        "An authorised user can restore the document back to AntLegal Case Files.",
        "An authorised user can permanently delete the document when required.",
        "Restoring or deleting a document refreshes the filing-pack information.",
    ]),
    ("User Workflow", [
        "Open a case in AntLegal.",
        "Upload case documents, photographs or court forms.",
        "Generate or update the Master Case Filing PDF.",
        "Open DocuMind from the case workspace.",
        "Review documents and create highlights, excerpts, comments and mindmap cards.",
        "Save a version or share the annotated draft for review.",
        "Continue managing the case, documents and reviewers from AntLegal.",
    ]),
    ("Main Benefit", [
        "AntLegal manages the legal case and DocuMind provides the intelligent document workspace.",
        "Law firm users do not need to manually upload the same case documents into both applications.",
        "Annotations, evidence and legal notes remain connected to the correct case and document source.",
        "The integration provides one workflow for case management, document review, mindmapping and team collaboration.",
    ]),
]


def set_font(run, size, bold=False, color=TEXT):
    run.font.name = "Arial"
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Arial")
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor.from_string(color)


def add_bottom_border(paragraph):
    p_pr = paragraph._p.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "7")
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), "4472C4")
    borders.append(bottom)
    p_pr.append(borders)


def add_heading(document, text, first=False):
    paragraph = document.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(0 if first else 13)
    paragraph.paragraph_format.space_after = Pt(8)
    paragraph.paragraph_format.keep_with_next = True
    run = paragraph.add_run(text)
    set_font(run, 17 if first else 14, bold=True, color=BLUE)
    add_bottom_border(paragraph)


def add_feature(document, text):
    paragraph = document.add_paragraph()
    paragraph.paragraph_format.space_after = Pt(5)
    paragraph.paragraph_format.line_spacing = 1.08
    run = paragraph.add_run(text)
    set_font(run, 10)


def build():
    document = Document()
    section = document.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(1.7)
    section.bottom_margin = Cm(1.7)
    section.left_margin = Cm(2.4)
    section.right_margin = Cm(2.4)

    document.core_properties.title = "AntLegal and DocuMind Integration Feature List"
    document.core_properties.subject = "How AntLegal Law Firm Management and DocuMind work together"
    document.core_properties.author = "AntLegal"

    title = document.add_paragraph()
    title.paragraph_format.space_after = Pt(16)
    run = title.add_run("AntLegal and DocuMind Integration Features")
    set_font(run, 22, bold=True, color="0E2340")

    for index, (heading, items) in enumerate(FEATURES):
        add_heading(document, heading, first=index == 0)
        for item in items:
            add_feature(document, item)

    document.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
