"""Create simple Advocate and Client feature-list Word documents for AntLegal."""

from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


DOCS = Path(__file__).resolve().parent
BLUE = "1F4E79"
TEXT = "111827"


ADVOCATE_FEATURES = [
    ("Dashboard", [
        "View an overview of assigned cases, clients, hearings and pending tasks.",
        "View recent cases and recent clients.",
        "Quickly open cases, clients, documents and the calendar.",
    ]),
    ("Firm Switcher", [
        "View the currently active law firm.",
        "Switch between different law firm workspaces when the advocate belongs to multiple firms.",
    ]),
    ("My Clients", [
        "View and search client records.",
        "Add a new client manually.",
        "Create and share a client joining link.",
        "View and update client contact details and case information.",
        "View client documents and linked legal matters.",
        "Convert a client lead into an official case file.",
    ]),
    ("CRM & Leads", [
        "View and manage client leads.",
        "Track leads through different stages of the client pipeline.",
        "Open a lead and create a case from the lead information.",
    ]),
    ("Case Management", [
        "View all cases assigned to the advocate.",
        "Create a new case.",
        "View and edit case details.",
        "Track case status, evidence, hearings and filing progress.",
        "Open the complete document workspace for a case.",
    ]),
    ("Case Filing Pack", [
        "View all verified official documents included in the case filing pack.",
        "Upload a document directly to the case filing pack.",
        "View each document's file index, title, PDF page range, document type and annexure.",
        "View who uploaded the document and its verification status.",
        "Search case filing records and change the number of records displayed per page.",
        "Open and view an individual case document.",
        "Download or delete a case document when permitted.",
        "Add or edit the annexure name of a document.",
        "Move or copy a document between the Case Filing Pack and Supporting Files.",
        "Reorder filing-pack documents and automatically number annexures.",
    ]),
    ("Master Case Filing PDF", [
        "Automatically compile verified case documents, photographs and finalized court forms into one Master PDF.",
        "Keep the Master Case Filing Pack pinned at the top of the document list.",
        "View the complete page range of the compiled Master PDF.",
        "Generate automatic bookmarks for the documents included in the Master PDF.",
        "Open, download, delete or regenerate the Master Case Filing PDF.",
        "Open the Master PDF in DocuMind for drafting, annotation and mindmap work.",
    ]),
    ("Client Document Requests", [
        "Request a document directly from the client.",
        "Track pending, uploaded, verified and rejected document requests.",
        "Open and review a document uploaded by the client.",
        "Verify an uploaded client document and automatically add it to the Case Filing Pack.",
        "Reject an incorrect document and allow the client to upload it again.",
        "Upload and verify a requested document on behalf of the client when required.",
    ]),
    ("Supporting Files", [
        "Store evidence, research material and reference documents separately from the official filing pack.",
        "Upload documents that should not be merged into the Master Filing PDF.",
        "Search, view, download and delete supporting files.",
        "Move or copy a supporting file into the Case Filing Pack.",
        "Move or copy an official case document into Supporting Files.",
    ]),
    ("Court Forms", [
        "Open the library of available court-form templates.",
        "Create a case-specific court form from a template.",
        "Fill and edit the fields of a court form.",
        "Add advocate and client signatures to the required form positions.",
        "Save an unfinished court form as a draft.",
        "Preview and download the completed court form.",
        "Finalize a court form and automatically add it to the Case Filing Pack.",
        "Add or edit the annexure name of a finalized court form.",
        "Delete a court form when permitted.",
    ]),
    ("Personalized Templates", [
        "Create a custom legal template for the selected case.",
        "Prepare case-specific affidavits, petitions, notices and other legal documents.",
        "Edit and reuse personalized template content.",
        "Add the completed personalized document to the Case Filing Pack.",
        "Remove a personalized document from the filing pack when required.",
    ]),
    ("Document Drafting with DocuMind", [
        "Open case documents and the Master PDF in the DocuMind drafting workspace.",
        "Highlight text and create excerpts, comments, bookmarks and tags.",
        "Create mindmap cards connected to the original document pages.",
        "Draw, annotate and link evidence from different case documents.",
        "Save draft versions and restore an earlier document workspace.",
        "Share annotated drafts with other users for review and comments.",
    ]),
    ("Shared Drafts", [
        "View legal drafts shared for review.",
        "Review document annotations and comments.",
        "Collaborate with team members on shared legal documents.",
    ]),
    ("My Paralegals", [
        "View paralegals assigned to the advocate.",
        "Add a paralegal.",
        "Manage paralegal support for legal matters.",
    ]),
    ("Calendar", [
        "View hearings, meetings, deadlines, tasks, consultations and filing dates.",
        "Create a new calendar event.",
        "Add the event date, time, location, court, client and notes.",
        "Set the event type and priority.",
        "Open and manage event details.",
    ]),
    ("Time & Billing", [
        "View the firm ledger and personal timesheet.",
        "Log time for court appearances, legal research, drafting, meetings, consultations and travel.",
        "View unbilled time entries that are ready for invoicing.",
        "View total earnings, pending payments and invoices.",
        "Search invoices and filter them by status.",
        "Open invoice and time-entry details.",
    ]),
    ("Client Chat", [
        "Client Chat is available in the navigation and is currently marked as coming soon.",
    ]),
    ("Profile", [
        "View and update personal and professional profile information.",
        "Update the advocate profile image and contact details.",
    ]),
    ("Settings", [
        "Manage advocate account security settings.",
        "Change the account password.",
    ]),
    ("Sign Out", [
        "Securely sign out from the Advocate account.",
    ]),
]


CLIENT_FEATURES = [
    ("Overview", [
        "View an overview of cases, cases in progress, upcoming hearings and documents.",
        "View recent case activities.",
        "Quickly open cases, documents, hearings and messages.",
    ]),
    ("My Cases", [
        "View all cases linked to the client account.",
        "Open a case and view its current progress.",
        "View case milestones, hearing dates and case information.",
        "View documents and billing information linked to a case.",
    ]),
    ("Shared Drafts", [
        "View legal drafts shared by the law firm.",
        "Review shared document annotations and comments.",
        "Participate in the legal document review process.",
    ]),
    ("Documents", [
        "View documents shared by the legal team.",
        "Open case files, court orders and legal filings.",
        "Download available documents.",
        "View individual document details.",
    ]),
    ("Calendar", [
        "View upcoming hearings and important case dates.",
        "Open and view event details.",
        "Change the calendar view and move between dates.",
        "The Client calendar is view-only and does not allow creating events.",
    ]),
    ("Invoices", [
        "View all invoices received from the law firm.",
        "View total due, total paid and overdue invoice information.",
        "Search invoices by invoice number.",
        "Filter invoices by unpaid, paid and overdue status.",
        "Open and review complete invoice details.",
        "Record payment information for an unpaid invoice.",
    ]),
    ("Messages", [
        "Messages is available in the navigation and is currently marked as coming soon.",
    ]),
    ("Profile", [
        "View and update personal profile information.",
        "Update contact details, profile image and identity information.",
    ]),
    ("Settings", [
        "Manage Client account security settings.",
        "Change the account password.",
        "View password strength and password safety guidance.",
    ]),
    ("Sign Out", [
        "Securely sign out from the Client account.",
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


def create_document(title, features, filename):
    document = Document()
    section = document.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(1.7)
    section.bottom_margin = Cm(1.7)
    section.left_margin = Cm(2.4)
    section.right_margin = Cm(2.4)

    document.core_properties.title = title
    document.core_properties.subject = f"Simple list of {title.lower()}"
    document.core_properties.author = "AntLegal"

    title_paragraph = document.add_paragraph()
    title_paragraph.paragraph_format.space_after = Pt(16)
    run = title_paragraph.add_run(title)
    set_font(run, 23, bold=True, color="0E2340")

    for index, (heading, items) in enumerate(features):
        add_heading(document, heading, first=index == 0)
        for item in items:
            add_feature(document, item)

    output = DOCS / filename
    document.save(output)
    print(output)


if __name__ == "__main__":
    create_document("Advocate Features", ADVOCATE_FEATURES, "AntLegal_Advocate_Feature_List.docx")
    create_document("Client Features", CLIENT_FEATURES, "AntLegal_Client_Feature_List.docx")
