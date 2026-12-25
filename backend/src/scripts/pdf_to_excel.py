import fitz
import sys
import os
import re
import json

ILLEGAL_XML_RE = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f]')
INVALID_SHEET_CHARS_RE = re.compile(r'[\\/*?:\[\]]')


def sanitize_cell_val(val):
    if val is None:
        return ""
    if isinstance(val, (int, float)):
        return val
    s = ILLEGAL_XML_RE.sub('', str(val)).strip()
    # Convert clean numeric values to int/float so Excel formulas work natively
    if re.fullmatch(r'-?\d+', s):
        try:
            return int(s)
        except ValueError:
            pass
    if re.fullmatch(r'-?\d+\.\d+', s):
        try:
            return float(s)
        except ValueError:
            pass
    return s


def sanitize_sheet_title(name, fallback, seen):
    cleaned = INVALID_SHEET_CHARS_RE.sub('_', str(name or '')).strip()
    base = (cleaned or fallback)[:27]
    candidate = base
    counter = 2
    while candidate.lower() in seen:
        candidate = f"{base[:24]}_{counter}"
        counter += 1
    seen.add(candidate.lower())
    return candidate


def style_worksheet(sheet, rows):
    """Apply professional header fill, borders, zebra rows, freeze panes, and auto-fit widths."""
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter

    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    body_font = Font(name="Calibri", size=10, color="1E293B")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    thin_side = Side(style="thin", color="CBD5E1")
    cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    col_widths = {}
    for r_idx, row_vals in enumerate(rows, start=1):
        if not isinstance(row_vals, (list, tuple)):
            continue
        for c_idx, raw_val in enumerate(row_vals, start=1):
            val = sanitize_cell_val(raw_val)
            cell = sheet.cell(row=r_idx, column=c_idx, value=val)
            cell.border = cell_border
            is_num = isinstance(val, (int, float))
            horiz = "right" if (is_num and r_idx > 1) else "left"

            if r_idx == 1:
                cell.fill = header_fill
                cell.font = header_font
                cell.alignment = Alignment(horizontal=horiz, vertical="center", wrap_text=True)
            else:
                cell.font = body_font
                if r_idx % 2 == 0:
                    cell.fill = zebra_fill
                cell.alignment = Alignment(horizontal=horiz, vertical="top", wrap_text=True)

            text_len = len(str(val)) if val != "" else 0
            col_widths[c_idx] = max(col_widths.get(c_idx, 10), min(text_len + 4, 48))

    for c_idx, width in col_widths.items():
        sheet.column_dimensions[get_column_letter(c_idx)].width = width

    if len(rows) > 1:
        sheet.freeze_panes = "A2"
        sheet.row_dimensions[1].height = 24


def pdf_to_xlsx_gemini(input_path, output_path, api_key, model_name='qwen/qwen3.8-27b'):
    try:
        import urllib.request
        import openpyxl
    except ImportError:
        pdf_to_xlsx_direct(input_path, output_path)
        return

    try:
        doc_in = fitz.open(input_path)
        extracted = "\n\n".join(page.get_text().strip() for page in doc_in if page.get_text().strip())
        doc_in.close()
        if not extracted:
            pdf_to_xlsx_direct(input_path, output_path)
            return

        prompt = (
            "Extract all tabular and structured data from this PDF text. For each table or logical section, "
            "return a JSON array of objects with SheetName and Rows (where Rows[0] is the header row):\n"
            '[{"SheetName": "Table1", "Rows": [["Col1", "Col2"], ["Val1", "Val2"]]}]\n'
            "Return ONLY a valid JSON array with no markdown or commentary.\n\n"
            + extracted[:18000]
        )

        raw_content = None
        last_err = None
        for groq_model in ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"):
            try:
                payload = json.dumps({
                    "model": groq_model,
                    "messages": [{"role": "user", "content": prompt}],
                }).encode("utf-8")

                req = urllib.request.Request(
                    "https://api.groq.com/openai/v1/chat/completions",
                    data=payload,
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                        "User-Agent": "Mozilla/5.0 (compatible; OmniPDF/1.0)",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=45) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                raw_content = re.sub(r"<think>[\s\S]*?</think>", "", data["choices"][0]["message"]["content"], flags=re.IGNORECASE).strip()
                break
            except Exception as model_err:
                last_err = model_err
                continue
        if raw_content is None:
            raise last_err or RuntimeError("All Groq models failed")

        arr_match = re.search(r"\[[\s\S]*\]", raw_content)
        if not arr_match:
            raise ValueError("No JSON array found in AI response")
        tables_data = json.loads(arr_match.group(0))
    except Exception as e:
        print(f"AI Excel conversion failed: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_xlsx_direct(input_path, output_path)
        return

    try:
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        if not isinstance(tables_data, list):
            raise ValueError("AI output was not a JSON list.")

        seen_titles = set()
        for table_idx, table_info in enumerate(tables_data):
            if not isinstance(table_info, dict):
                continue
            rows = table_info.get("Rows", [])
            if not rows:
                continue
            sheet_name = sanitize_sheet_title(table_info.get("SheetName"), f"Table_{table_idx + 1}", seen_titles)
            sheet = wb.create_sheet(title=sheet_name)
            style_worksheet(sheet, rows)

        if not wb.sheetnames:
            pdf_to_xlsx_direct(input_path, output_path)
            return

        wb.save(output_path)
    except Exception as e:
        print(f"Error saving styled XLSX from AI output: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_xlsx_direct(input_path, output_path)


def pdf_to_xlsx_direct(input_path, output_path):
    try:
        import openpyxl
        wb = openpyxl.Workbook()
        wb.remove(wb.active)

        doc = fitz.open(input_path)
        seen_titles = set()
        table_count = 0

        for p_idx, page in enumerate(doc):
            tables = page.find_tables()
            for t_idx, table in enumerate(tables):
                rows = table.extract()
                if not rows:
                    continue
                table_count += 1
                sheet_name = sanitize_sheet_title(f"Page{p_idx + 1}_Table{t_idx + 1}", f"Table_{table_count}", seen_titles)
                sheet = wb.create_sheet(title=sheet_name)
                style_worksheet(sheet, rows)

        if table_count == 0:
            all_rows = [["Page", "Content"]]
            for p_idx, page in enumerate(doc, start=1):
                for raw_line in page.get_text().splitlines():
                    line = raw_line.strip()
                    if not line:
                        continue
                    parts = [p.strip() for p in re.split(r"\s{2,}|\t+", line) if p.strip()]
                    if len(parts) > 1:
                        all_rows.append([p_idx] + parts)
                    else:
                        all_rows.append([p_idx, line])
            sheet = wb.create_sheet(title="Extracted_Data")
            style_worksheet(sheet, all_rows)

        wb.save(output_path)
        doc.close()
    except Exception as e:
        print(f"Direct PDF to XLSX conversion failed: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python pdf_to_excel.py <input_path> <output_path> [api_key]", file=sys.stderr)
        sys.exit(1)

    in_p = sys.argv[1]
    out_p = sys.argv[2]
    key = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() and sys.argv[3] != "undefined" else ""
    model_name = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4].strip() and sys.argv[4] != "undefined" else "qwen/qwen3.8-27b"

    if key:
        pdf_to_xlsx_gemini(in_p, out_p, key, model_name)
    else:
        pdf_to_xlsx_direct(in_p, out_p)
