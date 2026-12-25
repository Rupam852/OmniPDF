import fitz
import sys
import html
import os
import shutil
import subprocess
import tempfile
import openpyxl


def prepare_fit_to_page_xlsx(input_path, tmpdir):
    """Apply Fit-to-1-Page-Wide (and Landscape for wide sheets) on a temp .xlsx copy so LibreOffice never splits columns."""
    ext = os.path.splitext(input_path)[1].lower()
    if ext not in ('.xlsx', '.xlsm'):
        return input_path
    try:
        wb = openpyxl.load_workbook(input_path)
        for ws in wb.worksheets:
            ws.sheet_properties.pageSetUpPr.fitToPage = True
            ws.page_setup.fitToWidth = 1
            ws.page_setup.fitToHeight = 0
            if (ws.max_column or 0) > 5:
                ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
            ws.page_setup.paperSize = ws.PAPERSIZE_A4
        temp_xlsx = os.path.join(tmpdir, os.path.basename(input_path))
        wb.save(temp_xlsx)
        return temp_xlsx
    except Exception:
        return input_path


def try_libreoffice_convert(input_path, output_path):
    """Use LibreOffice Calc headless if installed for pixel-perfect XLS/XLSX->PDF."""
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return False
    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            source_path = prepare_fit_to_page_xlsx(input_path, tmpdir)
            subprocess.run(
                [soffice, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, source_path],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=60,
            )
            base = os.path.splitext(os.path.basename(source_path))[0] + ".pdf"
            generated = os.path.join(tmpdir, base)
            if os.path.exists(generated):
                shutil.move(generated, output_path)
                return True
    except Exception as e:
        print(f"LibreOffice Excel conversion failed, falling back to table renderer: {e}", file=sys.stderr)
    return False


def read_sheets_fallback(input_path):
    """Read sheets as [(sheet_name, rows)] for .xlsx (openpyxl), .xls (xlrd), and .csv."""
    ext = os.path.splitext(input_path)[1].lower()
    if ext == '.csv':
        import csv
        with open(input_path, 'r', encoding='utf-8-sig', errors='replace', newline='') as f:
            rows = list(csv.reader(f))
        return [('Sheet1', rows)]
    if ext == '.xls':
        import xlrd
        book = xlrd.open_workbook(input_path)
        sheets = []
        for sheet in book.sheets():
            rows = [[sheet.cell_value(r, c) for c in range(sheet.ncols)] for r in range(sheet.nrows)]
            sheets.append((sheet.name, rows))
        return sheets
    wb = openpyxl.load_workbook(input_path, data_only=True)
    sheets = []
    for sheet_name in wb.sheetnames:
        sheet = wb[sheet_name]
        rows = [[cell.value for cell in row] for row in sheet.iter_rows(values_only=False)]
        sheets.append((str(sheet_name), rows))
    return sheets


def excel_to_pdf(input_path, output_path):
    if try_libreoffice_convert(input_path, output_path):
        return
    try:
        sheets = read_sheets_fallback(input_path)
    except Exception as e:
        print(f"Error loading Excel file: {e}", file=sys.stderr)
        sys.exit(1)
        
    # Trim trailing empty columns per sheet so empty formatted columns don't force Landscape
    cleaned_sheets = []
    max_cols = 0
    for sheet_name, rows in cleaned_sheets:
        if not rows or all(all(v is None or str(v) == '' for v in row) for row in rows):
            continue
        last_non_empty_col = 0
        for row in rows:
            for c_idx in range(len(row) - 1, -1, -1):
                if row[c_idx] is not None and str(row[c_idx]).strip() != '':
                    if c_idx + 1 > last_non_empty_col:
                        last_non_empty_col = c_idx + 1
                    break
        if last_non_empty_col == 0:
            continue
        trimmed_rows = [row[:last_non_empty_col] for row in rows]
        cleaned_sheets.append((sheet_name, trimmed_rows))
        if last_non_empty_col > max_cols:
            max_cols = last_non_empty_col

    is_wide = max_cols > 5
    page_w, page_h = (842, 595) if is_wide else (595, 842)
    font_px = "7.5px" if max_cols > 8 else "8.5px"

    css = f"""
    @page {{ size: {'A4 landscape' if is_wide else 'A4 portrait'}; margin: 10mm; }}
    body {{ font-family: Helvetica, Arial, sans-serif; color: #1e293b; margin: 0; padding: 0; }}
    h2 {{ color: #1e3a8a; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4px; font-size: 13px; margin: 0 0 8px 0; }}
    table {{ border-collapse: collapse; width: 100%; table-layout: auto; font-size: {font_px}; margin-bottom: 16px; }}
    th, td {{ border: 0.75px solid #cbd5e1; padding: 4px 5px; word-wrap: break-word; vertical-align: top; }}
    tr.header td {{ background-color: #e2e8f0; font-weight: bold; color: #0f172a; }}
    tr.even td {{ background-color: #f8fafc; }}
    .sheet-break {{ page-break-before: always; }}
    """

    html_content = f"<html><head><style>{css}</style></head><body>"
    rendered_sheets = 0

    for sheet_name, rows in cleaned_sheets:
        if not rows or all(all(v is None or str(v) == '' for v in row) for row in rows):
            continue

        break_cls = " class='sheet-break'" if rendered_sheets > 0 else ""
        rendered_sheets += 1
        html_content += f"<h2{break_cls}>{html.escape(str(sheet_name))}</h2>"
        html_content += "<table>"

        for row_idx, row in enumerate(rows):
            if all(v is None or str(v) == '' for v in row):
                continue

            row_cls = "header" if row_idx == 0 else ("even" if row_idx % 2 == 0 else "")
            html_content += f"<tr class='{row_cls}'>"
            for cell_val in row:
                val = str(cell_val) if cell_val is not None else ""
                try:
                    float(val)
                    align_style = "text-align: right;"
                except ValueError:
                    align_style = "text-align: left;"

                html_content += f"<td style='{align_style}'>{html.escape(val)}</td>"
            html_content += "</tr>"
        html_content += "</table>"

    html_content += "</body></html>"

    try:
        story = fitz.Story(html=html_content)
        writer = fitz.DocumentWriter(output_path)
        mediabox = fitz.Rect(0, 0, page_w, page_h)
        content_rect = fitz.Rect(28, 28, page_w - 28, page_h - 28)
        more = True
        while more:
            dev = writer.begin_page(mediabox)
            more, _ = story.place(content_rect)
            story.draw(dev, None)
            writer.end_page()
        writer.close()
    except Exception as e:
        print(f"Error generating PDF: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python excel_to_pdf.py <input_path> <output_path>", file=sys.stderr)
        sys.exit(1)
    excel_to_pdf(sys.argv[1], sys.argv[2])
