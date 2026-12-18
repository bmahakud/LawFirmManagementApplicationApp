"""Create a simple AntLegal login-page feature list."""

from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


OUTPUT = Path(__file__).resolve().parent / "AntLegal_Login_Page_Feature_List.docx"
BLUE = "1F4E79"
TEXT = "111827"


FEATURES = [
    ("Login Page", [
        "Users can log in using their email address or username and password.",
        "Users can show or hide the entered password.",
        "Users receive an error message when the login information is incorrect.",
        "Inactive users are asked to contact the administrator.",
        "Users are automatically redirected to their role-based dashboard after login.",
    ]),
    ("OTP Login", [
        "Users can log in using an OTP instead of a password.",
        "OTP login is available for both registered email addresses and phone numbers.",
        "Users can request a six-digit verification code.",
        "Users can enter and verify the OTP to access their account.",
        "Users can change the email address or phone number before verifying the OTP.",
    ]),
    ("Forgot Password", [
        "Users can find their account using an email address or phone number.",
        "Users can receive a password recovery OTP by email or phone.",
        "Users can verify the recovery OTP.",
        "Users can create and confirm a new password.",
    ]),
    ("Create Account", [
        "Users can create a Client account.",
        "Users can create an Advocate account.",
        "Users can create a new Law Firm account when law firm registration is enabled.",
        "New users can enter their personal, contact, address and security information.",
    ]),
    ("Account Access", [
        "The login page supports Platform Owner, Partner Manager and Super Admin accounts.",
        "The login page supports Firm Admin, Advocate, Paralegal and Client accounts.",
        "Each user is sent to the correct portal according to their account role.",
    ]),
    ("Login Page Design", [
        "The page displays the AntLegal branding and law firm information.",
        "The login form works on desktop, tablet and mobile screen sizes.",
        "The page displays loading progress while the login request is being processed.",
        "The page provides links for account creation and password recovery.",
        "The page displays security, Terms and Privacy Policy information.",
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

    document.core_properties.title = "AntLegal Login Page Feature List"
    document.core_properties.subject = "Simple list of AntLegal login-page features"
    document.core_properties.author = "AntLegal"

    title = document.add_paragraph()
    title.paragraph_format.space_after = Pt(16)
    run = title.add_run("AntLegal Login Page Features")
    set_font(run, 23, bold=True, color="0E2340")

    for index, (heading, items) in enumerate(FEATURES):
        add_heading(document, heading, first=index == 0)
        for item in items:
            add_feature(document, item)

    document.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
