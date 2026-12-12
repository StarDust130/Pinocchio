"""Build the synthetic enterprise handbooks with ReportLab 5.1.3."""
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.platypus.tableofcontents import TableOfContents

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "datasets/deep"
PUBLIC = ROOT / "public/deep"
WIDTH, HEIGHT = A4
MARGIN = 55
BODY_WIDTH = WIDTH - 2 * MARGIN
INK = colors.HexColor("#1D292E")
SECONDARY = colors.HexColor("#45545A")
LINE = colors.HexColor("#D4DCDC")
TINT = colors.HexColor("#F1F5F5")

EXAMPLES = [
    ("support", "customer-support-handbook", "Customer Support Handbook", "Harborline Service Operations", "2.4", "#256559",
     "Order support, subscriptions, regional restrictions and case escalation",
     "Customer Support, Billing and Fulfillment",
     {1: "Scope and customer authority", 2: "Orders and delivery", 5: "Returns and subscriptions", 8: "Consent and escalation", 10: "Regional requirements and exceptions", 13: "Reconciliation and policy history"}),
    ("academy", "software-training-manual", "Software Training Manual", "Meridian CRM Enablement", "3.2", "#315789",
     "Workspace administration, customer onboarding and live case workflows",
     "Workspace Administrators, Operators and Reviewers",
     {1: "Workspace access", 5: "Customer registration and onboarding", 11: "Imports, case routing and review", 17: "Case administration and exports", 23: "Incidents, revocation and offline work", 26: "Regional and regulated workflows", 31: "Troubleshooting and release changes"}),
    ("inspection", "facility-inspection-rulebook", "Facility Inspection Rulebook", "Alder Facilities Inspection Office", "4.1", "#805335",
     "Internal requirements for site observations, evidence and report disposition",
     "Field inspectors, site supervisors and receiving managers",
     {1: "Scope and inspection roles", 4: "Routes and clearances", 9: "Measurement and evidence", 12: "Working conditions and installed equipment", 19: "Storage, temperature and loading", 25: "Asset and maintenance records", 32: "Corrective actions and conflicting observations", 37: "Sign-off, revisions and temporary exceptions"}),
]


def subgroups(text):
    return {
        int(section): body.strip()
        for section, body in re.findall(r"(?ms)^## (\d+)\n(.*?)(?=^## \d+\n|\Z)", text)
    }


class Handbook(SimpleDocTemplate):
    def afterFlowable(self, flowable):
        if not isinstance(flowable, Paragraph) or not hasattr(flowable, "entry"):
            return
        level, anchor = flowable.entry
        self.canv.bookmarkPage(anchor)
        self.canv.addOutlineEntry(flowable.getPlainText(), anchor, level=level)
        self.notify("TOCEntry", (level, flowable.getPlainText(), self.page, anchor))


def paint(example):
    key, filename, title, organization, version, accent, subtitle, audience, chapters = example
    accent = colors.HexColor(accent)
    rows = [line.split("|") for line in (DATA / f"{key}.txt").read_text().splitlines() if line]
    details = subgroups((DATA / f"{key}-detail.md").read_text())
    if set(details) != {int(row[0]) for row in rows}:
        raise ValueError(f"Missing or unmatched detail sections for {key}")

    def style(name, **keywords):
        return ParagraphStyle(name, fontName="Helvetica", textColor=INK, **keywords)

    body = style("body", fontSize=10.5, leading=14.2, spaceAfter=7, splitLongWords=False)
    bullet = style("list", fontSize=10.5, leading=14.2, leftIndent=16, firstLineIndent=-16, spaceAfter=4)
    chapter = style("chapter", fontSize=16, leading=20, spaceBefore=15, spaceAfter=9, keepWithNext=True)
    chapter.fontName = "Helvetica-Bold"
    chapter.textColor = accent
    section = style("section", fontSize=12.7, leading=16, spaceBefore=12, spaceAfter=6, keepWithNext=True)
    section.fontName = "Helvetica-Bold"
    subhead = style("subhead", fontSize=10.5, leading=14, spaceBefore=7, spaceAfter=4, keepWithNext=True)
    subhead.fontName = "Helvetica-Bold"
    small = style("small", fontSize=9.5, leading=12.6, spaceAfter=4)
    header_cell = style("table header", fontSize=9.4, leading=12)
    header_cell.fontName = "Helvetica-Bold"
    cell = style("table cell", fontSize=9.4, leading=12)
    cover_title = style("cover title", fontSize=29, leading=33, spaceAfter=14)
    cover_title.fontName = "Helvetica-Bold"
    lead = style("subtitle", fontSize=13, leading=18, spaceAfter=15)
    toc_title = style("contents title", fontSize=21, leading=27, spaceAfter=14)
    toc_title.fontName = "Helvetica-Bold"
    toc_0 = style("toc chapter", fontSize=10.6, leading=15, spaceBefore=6, textTransform=None)
    toc_0.fontName = "Helvetica-Bold"
    toc_1 = style("toc section", fontSize=9.4, leading=12.7, leftIndent=13)

    def paragraph(text, paragraph_style=body):
        safe = re.sub(r"\*([^*]+)\*", r"<i>\1</i>", escape(text))
        return Paragraph(safe, paragraph_style)

    def heading(text, heading_style, level, anchor):
        flow = paragraph(text, heading_style)
        flow.entry = (level, anchor)
        return flow

    def table(rows):
        columns = len(rows[0])
        if any(len(row) != columns for row in rows):
            raise ValueError(f"Wrong number of table columns in {filename}: {rows[0]}")
        proportions = {
            2: [0.34, 0.66], 3: [0.29, 0.33, 0.38], 4: [0.27, 0.23, 0.24, 0.26],
            5: [0.23, 0.20, 0.18, 0.18, 0.21],
        }[columns]
        data = [[paragraph(v, header_cell if i == 0 else cell) for v in row] for i, row in enumerate(rows)]
        return Table(data, colWidths=[BODY_WIDTH * proportion for proportion in proportions], repeatRows=1,
                     hAlign="LEFT", spaceBefore=5, spaceAfter=11,
                     style=TableStyle([
                         ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2ECEB")),
                         ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, TINT]),
                         ("LINEBELOW", (0, 0), (-1, 0), 0.5, accent),
                         ("LINEBELOW", (0, 1), (-1, -1), 0.35, LINE),
                         ("VALIGN", (0, 0), (-1, -1), "TOP"),
                         ("LEFTPADDING", (0, 0), (-1, -1), 7),
                         ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                         ("TOPPADDING", (0, 0), (-1, -1), 5),
                         ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                     ]))

    def content(text, section_number):
        lines = text.splitlines()
        output = []
        block = []
        index = 0
        subsection = 1
        while index < len(lines):
            line = lines[index].strip()
            index += 1
            if line and not (line.startswith(("### ", "|", "- ")) or re.match(r"\d+\. ", line)):
                block.append(line)
                continue
            if block:
                output.append(paragraph(" ".join(block)))
                block = []
            if line.startswith("### "):
                subsection += 1
                output.append(paragraph(f"{section_number}.{subsection}  {line[4:]}", subhead))
            elif line.startswith("|"):
                cells = [line.lstrip("|").split("|")]
                while index < len(lines) and lines[index].startswith("|"):
                    cells.append(lines[index].lstrip("|").split("|"))
                    index += 1
                output.append(table([[value.strip() for value in row] for row in cells]))
            elif line:
                output.append(paragraph(line, bullet))
        if block:
            output.append(paragraph(" ".join(block)))
        return output

    def draw_frame(canvas, document):
        canvas.setStrokeColor(LINE)
        canvas.setLineWidth(0.5)
        canvas.line(MARGIN, 46, WIDTH - MARGIN, 46)
        canvas.setFillColor(SECONDARY)
        canvas.setFont("Helvetica", 8.5)
        canvas.drawString(MARGIN, 32, f"Synthetic training reference  |  Version {version}")
        canvas.drawRightString(WIDTH - MARGIN, 32, f"Page {document.page}")
        if document.page > 1:
            canvas.drawString(MARGIN, HEIGHT - 35, organization)
            canvas.drawRightString(WIDTH - MARGIN, HEIGHT - 35, title)
            canvas.line(MARGIN, HEIGHT - 43, WIDTH - MARGIN, HEIGHT - 43)

    document = Handbook(
        str(PUBLIC / f"{filename}.pdf"), pagesize=A4,
        leftMargin=MARGIN - 6, rightMargin=MARGIN - 6, topMargin=60, bottomMargin=58,
        title=title, author="Pinocchio synthetic example library", invariant=True, pageCompression=1,
    )
    toc = TableOfContents(levelStyles=[toc_0, toc_1], dotsMinLevel=0)
    story = [
        Spacer(1, 76),
        paragraph(organization.upper(), subhead),
        Spacer(1, 21),
        paragraph(title, cover_title),
        paragraph(subtitle, lead),
        table([
            ["Document control", "Details"],
            ["Version", version], ["Audience", audience],
            ["Classification", "Synthetic training reference"],
            ["Use", "Illustrative policies and workflows for evidence evaluation"],
        ]),
        Spacer(1, 12),
        paragraph("All named organizations, records and requirements in this document are fictional. The material is written for use in Pinocchio exercises and carries no operational authority.", small),
        PageBreak(),
        paragraph("Contents", toc_title),
        toc,
        PageBreak(),
    ]
    chapter_number = 0
    for number, name, rule, method, exception in rows:
        numeric = int(number)
        if numeric in chapters:
            chapter_number += 1
            story.append(heading(f"Chapter {chapter_number}  {chapters[numeric]}", chapter, 0, f"chapter-{chapter_number}"))
        story.extend([
            heading(f"{number}  {name}", section, 1, f"section-{number}"),
            paragraph(f"{number}.1  Requirements and boundaries", subhead),
            paragraph(rule),
            paragraph(method),
            paragraph(exception),
        ])
        story.extend(content(details[numeric], number))
    document.multiBuild(story, onFirstPage=draw_frame, onLaterPages=draw_frame)
    return document.page


if __name__ == "__main__":
    PUBLIC.mkdir(parents=True, exist_ok=True)
    counts = {example[0]: paint(example) for example in EXAMPLES}
    (ROOT / "src/deep/example-pages.json").write_text(json.dumps(counts, indent=2) + "\n")
    print(json.dumps(counts))
