"""Create a simple Super Admin feature list for AntLegal."""

from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


OUTPUT = Path(__file__).resolve().parent / "AntLegal_Super_Admin_Feature_List.docx"
BLUE = "1F4E79"
TEXT = "111827"


FEATURES = [
    ("Dashboard", [
        "View the complete overview of the law firm.",
        "View total cases, active cases and case status.",
        "View total advocates, admins, paralegals and clients.",
        "View total documents stored in the system.",
        "View branch information and recent activities.",
        "Quickly create a new case, add a client and open documents.",
    ]),
    ("Calendar", [
        "View court dates, meetings, hearings and other events.",
        "Create a new calendar event.",
        "Open and view event details.",
        "Manage the law firm's daily and monthly schedule.",
    ]),
    ("Case Management", [
        "View all law firm cases.",
        "Create a new case.",
        "Manage pre-litigation matters and court cases.",
        "View and edit case details.",
        "Track the case stage and filing progress.",
        "Manage case documents and court forms.",
        "Open the client details linked to a case.",
    ]),
    ("Shared Drafts", [
        "View documents and drafts shared for review.",
        "Review shared document annotations and comments.",
        "Work with team members on shared legal drafts.",
    ]),
    ("Activity Log", [
        "View activities performed by advocates, paralegals and clients.",
        "Search activities by name, action or record ID.",
        "Filter activities by role, person, work area and date.",
        "Monitor account, case, document, client, calendar, billing and firm activities.",
    ]),
    ("My Firms", [
        "View all registered law firm branches.",
        "Create a new firm branch.",
        "View branch details and branch status.",
        "Manage advocates, paralegals and clients of each branch.",
        "Update branch information and branch settings.",
    ]),
    ("User Management", [
        "Add and manage firm admins.",
        "Add and manage advocates.",
        "Add and manage paralegals.",
        "Add and manage clients.",
        "View and update user profiles.",
        "Assign admins and team members to firm branches.",
        "Manage advocate case assignments and paralegal support.",
        "View clients and their linked legal matters.",
    ]),
    ("Finance Overview", [
        "View total revenue and net profit.",
        "View pending invoices and outstanding payouts.",
        "View revenue and expense charts.",
        "View top clients and recent financial activities.",
        "Export financial information.",
    ]),
    ("Client Invoices", [
        "Create invoices for clients.",
        "View invoice history and payment status.",
        "Add time entries and expenses to an invoice.",
        "View paid, unpaid and overdue invoices.",
    ]),
    ("My Bills", [
        "View invoices received from the AntLegal platform.",
        "Check sent, paid and overdue platform invoices.",
        "Open and review invoice details.",
    ]),
    ("Payouts", [
        "Manage payouts for admins.",
        "Manage payouts for advocates.",
        "Manage payouts for paralegals.",
        "Review advocate time entries and expense claims.",
    ]),
    ("Expenses", [
        "Create a new law firm expense.",
        "View all recorded expenses.",
        "Open and update expense details.",
        "Link expenses with the related case when required.",
    ]),
    ("Financial Reports", [
        "View law firm financial reports.",
        "Review revenue, expenses, invoices and payout information.",
        "Use reports to monitor the financial performance of the firm.",
    ]),
    ("Subscriptions", [
        "View the current AntLegal subscription plan.",
        "Check subscription status, billing cycle and expiry date.",
        "View available subscription information.",
    ]),
    ("Profile", [
        "View personal profile information.",
        "Update identity and personal details.",
    ]),
    ("Settings", [
        "Manage account security settings.",
        "Change the account password.",
    ]),
    ("Log Out", [
        "Securely log out from the Super Admin account.",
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
    paragraph.paragraph_format.left_indent = Cm(0)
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

    document.core_properties.title = "AntLegal Super Admin Feature List"
    document.core_properties.subject = "Simple list of Super Admin features"
    document.core_properties.author = "AntLegal"

    title = document.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.LEFT
    title.paragraph_format.space_after = Pt(16)
    run = title.add_run("Super Admin Features")
    set_font(run, 23, bold=True, color="0E2340")

    for index, (heading, items) in enumerate(FEATURES):
        add_heading(document, heading, first=index == 0)
        for item in items:
            add_feature(document, item)

    document.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
