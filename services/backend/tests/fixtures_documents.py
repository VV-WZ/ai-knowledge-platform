"""In-memory document fixtures used by parser and API tests (no binary files in the repo)."""

from __future__ import annotations

import io


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf(pages: list[list[tuple[float, float, float, bool, str]]]) -> bytes:
    """Build a small valid PDF: pages -> [(x, y, font_size, bold, text)]."""
    objects: dict[int, bytes] = {}
    page_numbers: list[int] = []
    next_number = 5
    for lines in pages:
        page_number = next_number
        content_number = next_number + 1
        next_number += 2
        page_numbers.append(page_number)
        commands = ["BT"]
        for x, y, size, bold, text in lines:
            font = "/F2" if bold else "/F1"
            commands.append(f"{font} {size} Tf 1 0 0 1 {x} {y} Tm ({_escape(text)}) Tj")
        commands.append("ET")
        stream = "\n".join(commands).encode("latin-1")
        objects[content_number] = (
            f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream"
        )
        objects[page_number] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> "
            f"/Contents {content_number} 0 R >>"
        ).encode()

    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    kids = " ".join(f"{number} 0 R" for number in page_numbers)
    objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_numbers)} >>".encode()
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    objects[4] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"

    output = bytearray(b"%PDF-1.4\n")
    offsets: dict[int, int] = {}
    for number in sorted(objects):
        offsets[number] = len(output)
        output += f"{number} 0 obj\n".encode() + objects[number] + b"\nendobj\n"
    xref_at = len(output)
    max_number = max(objects)
    output += f"xref\n0 {max_number + 1}\n".encode()
    output += b"0000000000 65535 f \n"
    for number in range(1, max_number + 1):
        offset = offsets.get(number, 0)
        output += f"{offset:010d} 00000 n \n".encode()
    output += (
        f"trailer\n<< /Size {max_number + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n"
    ).encode()
    return bytes(output)


def sample_pdf() -> bytes:
    return build_pdf(
        [
            [
                (72, 720, 18, True, "Attention Is All You Need"),
                (72, 690, 12, True, "1 Introduction"),
                (72, 660, 10, False, "Transformers replace recurrence with attention mechanisms."),
                (72, 640, 10, False, "We report strong machine translation results on benchmarks."),
                (72, 600, 9, False, "Fig. 1. Model architecture overview."),
                (72, 560, 12, True, "2 Method"),
                (72, 530, 10, False, "Scaled dot product attention is the core building block."),
                (72, 480, 12, True, "References"),
                (72, 460, 8, False, "Vaswani, A., Shazeer, N., 2017. Attention is all you need."),
                (72, 446, 8, False, "[2] Devlin, J., Chang, M., 2019. BERT pretraining."),
            ]
        ]
    )


def blank_pdf() -> bytes:
    return build_pdf([[]])


def sample_docx() -> bytes:
    from docx import Document

    document = Document()
    document.add_heading("Attention Is All You Need", level=0)
    document.add_heading("1 Introduction", level=1)
    document.add_paragraph("Transformers replace recurrence with attention mechanisms.")
    document.add_heading("2 Method", level=2)
    document.add_paragraph("Scaled dot product attention is the core building block.")
    document.add_heading("References", level=1)
    document.add_paragraph("Vaswani, A., Shazeer, N., 2017. Attention is all you need.")
    document.add_paragraph("[2] Devlin, J., Chang, M., 2019. BERT pretraining.")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Model"
    table.cell(0, 1).text = "BLEU"
    table.cell(1, 0).text = "Transformer"
    table.cell(1, 1).text = "28.4"
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def sample_pptx() -> bytes:
    from pptx import Presentation

    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[1])
    slide.shapes.title.text = "Attention Is All You Need"
    body = slide.placeholders[1].text_frame
    body.text = "Background"
    body.add_paragraph().text = "Self-attention replaces recurrence"
    table_shape = slide.shapes.add_table(2, 2, 100000, 4000000, 3000000, 1000000)
    table_shape.table.cell(0, 0).text = "Model"
    table_shape.table.cell(0, 1).text = "BLEU"
    table_shape.table.cell(1, 0).text = "Transformer"
    table_shape.table.cell(1, 1).text = "28.4"
    buffer = io.BytesIO()
    presentation.save(buffer)
    return buffer.getvalue()


def sample_xlsx() -> bytes:
    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Results"
    sheet.append(["Model", "BLEU", "Params"])
    sheet.append(["Transformer", 28.4, 65])
    sheet.append(["LSTM", 25.1, 80])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()
