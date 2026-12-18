"""Create a simple AntLegal Platform Owner feature list."""

from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


OUTPUT = Path(__file__).resolve().parent / "AntLegal_Platform_Owner_Feature_List.docx"
BLUE = "1F4E79"
TEXT = "111827"


FEATURES = [
    ("Platform Owner Dashboard", [
        "View the complete overview of the AntLegal platform.",
        "View total law firms, active firms and suspended firms.",
        "View total users and active users across all law firms.",
        "View total cases, open cases, clients and documents.",
        "View case statistics for open, in-progress, won, lost and closed cases.",
        "View platform growth for a selected year or time period.",
        "View system activity and platform integrity information.",
        "Quickly register a new law firm or open Platform Settings.",
    ]),
    ("Platform Calendar", [
        "View platform and law firm events in Day, Week and Month views.",
        "Create a new calendar event.",
        "Select the law firm for which the event is being created.",
        "Create hearings, meetings, deadlines, tasks, consultations and filing events.",
        "Assign events to admins or advocates.",
        "Edit, reschedule, complete, cancel or delete events.",
    ]),
    ("Law Firm Management", [
        "View all law firms registered on the AntLegal platform.",
        "Register a new law firm.",
        "Search and open a law firm record.",
        "View the firm name, code, contact details, address and website.",
        "View all branches belonging to a law firm.",
        "Update the law firm profile and firm logo.",
        "Activate, deactivate or suspend a law firm account.",
    ]),
    ("Firm Subscription Control", [
        "View the subscription plan and subscription status of each law firm.",
        "View the subscription end date, trial end date and remaining access days.",
        "Extend the access period of a law firm.",
        "View branch limits, used branches and remaining branches.",
        "Monitor active, expired and suspended firm subscriptions.",
    ]),
    ("Firm Owner Management", [
        "View all Super Admin and Firm Owner accounts.",
        "Create a new Firm Owner account.",
        "Open and view the complete Firm Owner profile.",
        "Update account, contact and firm association details.",
        "Manage the active or inactive status of a Firm Owner account.",
    ]),
    ("Advocate Directory", [
        "View solo advocates registered on the platform.",
        "Search and review advocate account information.",
        "View advocate contact and professional details.",
        "Monitor advocate accounts across the platform.",
    ]),
    ("Client Directory", [
        "View individual clients registered on the platform.",
        "Search and review client account information.",
        "View client contact and profile details.",
        "Monitor client accounts across the platform.",
    ]),
    ("Partner Manager Management", [
        "View all Partner Manager accounts.",
        "Create a new Partner Manager.",
        "Open and update Partner Manager profile details.",
        "Assign and manage law firms connected with a Partner Manager.",
    ]),
    ("Sales Persons", [
        "The Sales Persons section is available in Platform Owner navigation.",
        "The CRM and Sales Pipeline is currently marked as coming soon.",
        "The planned section covers lead management, conversions and sales performance.",
    ]),
    ("Finance Overview", [
        "View the complete financial summary across all firms, clients and advocates.",
        "View total revenue, net profit, pending invoices and outstanding payouts.",
        "View revenue and expense charts.",
        "View financial totals for platform, client and advocate invoices.",
        "View top-performing law firms.",
        "View recent invoices, outstanding invoices and advocate payouts.",
    ]),
    ("Platform Invoices", [
        "Create subscription invoices for law firms.",
        "View all platform invoice records.",
        "View subscription details, billing dates and payment summary.",
        "Filter invoices by sent, paid and overdue status.",
        "Open and review complete invoice details.",
        "Record and monitor law firm subscription payments.",
    ]),
    ("Client Invoices", [
        "Create and manage invoices for solo advocates and clients.",
        "Add time entries and expenses to an invoice.",
        "View all, paid, unpaid and overdue invoices.",
        "Search and open complete invoice details.",
        "Monitor invoice amounts, due dates and payment status.",
    ]),
    ("Subscriptions", [
        "View all firm subscriptions and subscription plans.",
        "View plan price, billing cycle and current subscription status.",
        "View plan limits for advocates, paralegals, admins, users, clients, cases and branches.",
        "View the storage limit included with each plan.",
        "View whether billing, calendar, documents, reports and API access are included.",
        "Monitor firm-wise subscription usage and availability.",
    ]),
    ("Financial Reports", [
        "View platform-wide financial reports.",
        "Review revenue, expenses, invoices, subscriptions and payout information.",
        "Compare financial performance across law firms.",
        "Use reports to monitor the financial health of the AntLegal platform.",
    ]),
    ("Platform Settings", [
        "Manage Platform Owner password and account security settings.",
        "Enable or disable free trials for new law firms.",
        "Set the number of days provided in the default free-trial period.",
        "Save global onboarding rules for the complete platform.",
    ]),
    ("Profile", [
        "View the Platform Owner profile.",
        "Update personal, contact and identification details.",
        "Update the Platform Owner profile image.",
    ]),
    ("Log Out", [
        "Securely log out from the Platform Owner account.",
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

    document.core_properties.title = "AntLegal Platform Owner Feature List"
    document.core_properties.subject = "Simple list of AntLegal Platform Owner features"
    document.core_properties.author = "AntLegal"

    title = document.add_paragraph()
    title.paragraph_format.space_after = Pt(16)
    run = title.add_run("AntLegal Platform Owner Features")
    set_font(run, 23, bold=True, color="0E2340")

    for index, (heading, items) in enumerate(FEATURES):
        add_heading(document, heading, first=index == 0)
        for item in items:
            add_feature(document, item)

    document.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
