"""Create a simple AntLegal Calendar feature list."""

from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


OUTPUT = Path(__file__).resolve().parent / "AntLegal_Calendar_Feature_List.docx"
BLUE = "1F4E79"
TEXT = "111827"


FEATURES = [
    ("Calendar", [
        "View all law firm events in one calendar.",
        "View court hearings, meetings, deadlines, tasks, consultations and document filing dates.",
        "Open an event to view its complete details.",
        "Events are displayed with different colours according to their type.",
    ]),
    ("Calendar Views", [
        "View events in Day view.",
        "View events in Week view.",
        "View events in Month view.",
        "View the total number of events scheduled for the selected day.",
    ]),
    ("Date Navigation", [
        "Move to the previous or next day, week or month.",
        "Use the Today button to return to the current date.",
        "Use the date picker to open a particular date.",
        "The current date is highlighted in the calendar.",
    ]),
    ("Create Event", [
        "Create a new law firm calendar event.",
        "Create an event by selecting a date from the calendar.",
        "Enter the event title, start date and end date.",
        "Add the event location and court name.",
        "Link the event with a case when required.",
        "Add a description and notes for the event.",
    ]),
    ("Event Types", [
        "Create a Court Hearing event.",
        "Create a Client Meeting event.",
        "Create a Statutory Deadline event.",
        "Create an Administrative Task event.",
        "Create a Legal Consultation event.",
        "Create a Document Filing event.",
        "Create another type of event when required.",
    ]),
    ("Event Priority", [
        "Set an event as low priority.",
        "Set an event as standard priority.",
        "Set an event as high or critical priority.",
        "View the priority level inside the event details.",
    ]),
    ("Team Assignment", [
        "Assign an event to one or more team members.",
        "Search team members by name.",
        "Filter personnel by admin or advocate role.",
        "Remove an assigned team member or clear all assignments.",
    ]),
    ("Event Details", [
        "View the event date, start time and end time.",
        "View the court name and physical location.",
        "View the event priority and current status.",
        "View the linked case number and case title.",
        "View assigned team members.",
        "View the event description, notes and reminder information.",
    ]),
    ("Manage Event", [
        "Edit the event title, dates, location, court and notes.",
        "Reschedule an existing event.",
        "Mark an event as completed.",
        "Cancel a scheduled event.",
        "Delete an event when it is no longer required.",
    ]),
    ("Role-Based Calendar Access", [
        "Super Admin and authorised firm users can create and manage calendar events.",
        "Advocates can create and manage hearings, meetings, deadlines and tasks.",
        "Clients can view upcoming hearings and important dates.",
        "The Client calendar is view-only and does not allow event creation.",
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

    document.core_properties.title = "AntLegal Calendar Feature List"
    document.core_properties.subject = "Simple list of AntLegal calendar features"
    document.core_properties.author = "AntLegal"

    title = document.add_paragraph()
    title.paragraph_format.space_after = Pt(16)
    run = title.add_run("AntLegal Calendar Features")
    set_font(run, 23, bold=True, color="0E2340")

    for index, (heading, items) in enumerate(FEATURES):
        add_heading(document, heading, first=index == 0)
        for item in items:
            add_feature(document, item)

    document.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
