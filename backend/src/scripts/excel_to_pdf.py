import fitz
import sys
import html
import os
import shutil
import subprocess
import tempfile
import openpyxl


def try_libreoffice_convert(input_path, output_path):
    """Use LibreOffice Calc headless if installed for pixel-perfect XLS/XLSX->PDF."""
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
                timeout=60,
            )
            base = os.path.splitext(os.path.basename(input_path))[0] + ".pdf"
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
        
    html_content = "<html><body style='font-family: Arial, sans-serif; padding: 25px; color: #1e293b;'>"
    
    for sheet_name, rows in sheets:
        if not rows or all(all(v is None or str(v) == '' for v in row) for row in rows):
            continue
            
        html_content += f"<h2 style='color: #1e3a8a; border-bottom: 2px solid #cbd5e1; padding-bottom: 6px; font-size: 16px; margin-top: 20px;'>{html.escape(str(sheet_name))}</h2>"
        html_content += "<table style='border-collapse: collapse; font-size: 9px; margin-bottom: 30px; width: 100%; min-width: 400px;'>"
        
        for row_idx, row in enumerate(rows):
            if all(v is None or str(v) == '' for v in row):
                continue
                
            html_content += "<tr>"
            for cell_val in row:
                val = str(cell_val) if cell_val is not None else ""
                bg_style = "background-color: #f8fafc;" if row_idx == 0 else ""
                weight_style = "font-weight: bold; color: #0f172a;" if row_idx == 0 else ""
                
                try:
                    float(val)
                    align_style = "text-align: right;"
                except ValueError:
                    align_style = "text-align: left;"
                    
                html_content += f"<td style='border: 1px solid #cbd5e1; padding: 5px; min-width: 40px; {bg_style} {weight_style} {align_style}'>{html.escape(val)}</td>"
            html_content += "</tr>"
        html_content += "</table>"
        
    html_content += "</body></html>"
    
    try:
        fitz_doc = fitz.open(stream=html_content.encode('utf-8'), filetype='html')
        pdf_bytes = fitz_doc.convert_to_pdf()
        with open(output_path, "wb") as f:
            f.write(pdf_bytes)
        fitz_doc.close()
    except Exception as e:
        print(f"Error generating PDF: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python excel_to_pdf.py <input_path> <output_path>", file=sys.stderr)
        sys.exit(1)
    excel_to_pdf(sys.argv[1], sys.argv[2])
