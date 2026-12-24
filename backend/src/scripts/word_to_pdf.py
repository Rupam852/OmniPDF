import fitz
import sys
import html
import os
import shutil
import subprocess
import tempfile
import docx
from docx.oxml.text.paragraph import CT_P
from docx.oxml.table import CT_Tbl
from docx.table import Table
from docx.text.paragraph import Paragraph


def iter_block_items(doc):
    """Yield Paragraph and Table objects in exact document body order."""
    body = doc.element.body
    for child in body.iterchildren():
        if isinstance(child, CT_P):
            yield Paragraph(child, doc)
        elif isinstance(child, CT_Tbl):
            yield Table(child, doc)


def try_libreoffice_convert(input_path, output_path):
    """Use LibreOffice headless if installed for pixel-perfect DOCX->PDF."""
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return False
    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            subprocess.run(
                [soffice, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, input_path],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=45,
            )
            base = os.path.splitext(os.path.basename(input_path))[0] + ".pdf"
            generated = os.path.join(tmpdir, base)
            if os.path.exists(generated):
                shutil.move(generated, output_path)
                return True
    except Exception as e:
        print(f"LibreOffice conversion failed, falling back to A4 renderer: {e}", file=sys.stderr)
    return False


def word_to_pdf(input_path, output_path):
    if try_libreoffice_convert(input_path, output_path):
        return
    try:
        doc = docx.Document(input_path)
    except Exception as e:
        print(f"Error loading Word document: {e}", file=sys.stderr)
        sys.exit(1)

    css = """
    body {
      font-family: Helvetica, Arial, sans-serif;
      font-size: 10.5pt;
      line-height: 1.5;
      color: #1e293b;
    }
    h1 {
      color: #0f172a;
      font-size: 18pt;
      margin: 14pt 0 6pt 0;
      border-bottom: 1pt solid #cbd5e1;
      padding-bottom: 4pt;
    }
    h2 {
      color: #1e3a8a;
      font-size: 14pt;
      margin: 12pt 0 5pt 0;
    }
    h3 {
      color: #1d4ed8;
      font-size: 12pt;
      margin: 10pt 0 4pt 0;
    }
    p {
      margin: 0 0 6pt 0;
    }
    ul {
      margin: 2pt 0 6pt 16pt;
      padding: 0;
    }
    li {
      margin-bottom: 3pt;
    }
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 10pt 0;
      font-size: 9.5pt;
    }
    th, td {
      border: 0.75pt solid #94a3b8;
      padding: 5pt 6pt;
      text-align: left;
      vertical-align: top;
    }
    th {
      background-color: #f1f5f9;
      font-weight: bold;
      color: #0f172a;
    }
    """

    parts = ["<html><body>"]

    for block in iter_block_items(doc):
        if isinstance(block, Paragraph):
            text = block.text.strip()
            if not text:
                parts.append("<p>&nbsp;</p>")
                continue

            style_name = block.style.name.lower() if block.style and block.style.name else ""
            safe_text = html.escape(text)

            if "heading 1" in style_name or style_name == "title":
                parts.append(f"<h1>{safe_text}</h1>")
            elif "heading 2" in style_name or style_name == "subtitle":
                parts.append(f"<h2>{safe_text}</h2>")
            elif "heading 3" in style_name:
                parts.append(f"<h3>{safe_text}</h3>")
            elif "list" in style_name:
                parts.append(f"<ul><li>{safe_text}</li></ul>")
            else:
                p_html = ""
                for run in block.runs:
                    r_text = html.escape(run.text)
                    if not r_text:
                        continue
                    if run.bold:
                        r_text = f"<b>{r_text}</b>"
                    if run.italic:
                        r_text = f"<i>{r_text}</i>"
                    if run.underline:
                        r_text = f"<u>{r_text}</u>"
                    p_html += r_text
                parts.append(f"<p>{p_html or safe_text}</p>")

        elif isinstance(block, Table):
            parts.append("<table>")
            for r_idx, row in enumerate(block.rows):
                parts.append("<tr>")
                tag = "th" if r_idx == 0 else "td"
                for cell in row.cells:
                    cell_text = "<br/>".join(
                        html.escape(p.text.strip()) for p in cell.paragraphs if p.text.strip()
                    )
                    parts.append(f"<{tag}>{cell_text or '&nbsp;'}</{tag}>")
                parts.append("</tr>")
            parts.append("</table>")

    parts.append("</body></html>")
    html_content = "".join(parts)

    try:
        mediabox = fitz.paper_rect("a4")  # 595 x 842 pt (Standard A4)
        margin = 48  # ~0.67 inch clean margins
        where = mediabox + (margin, margin, -margin, -margin)

        story = fitz.Story(html=html_content, user_css=css)
        writer = fitz.DocumentWriter(output_path)
        more = True
        while more:
            dev = writer.begin_page(mediabox)
            more, _ = story.place(where)
            story.draw(dev, None)
            writer.end_page()
        writer.close()
    except Exception as e:
        print(f"Error generating A4 PDF: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python word_to_pdf.py <input_path> <output_path>", file=sys.stderr)
        sys.exit(1)
    word_to_pdf(sys.argv[1], sys.argv[2])
