import fitz
import sys
import os
import re

ILLEGAL_XML_RE = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f]')
INVALID_SHEET_CHARS_RE = re.compile(r'[\\/*?:\[\]]')

def sanitize_cell_val(val):
    if isinstance(val, str):
        return ILLEGAL_XML_RE.sub('', val)
    return val

def sanitize_sheet_title(name, fallback):
    cleaned = INVALID_SHEET_CHARS_RE.sub('_', str(name or '')).strip()
    return (cleaned or fallback)[:30]

def pdf_to_xlsx_gemini(input_path, output_path, api_key, model_name='openrouter/auto'):
    try:
        import urllib.request
        import openpyxl
        import json
    except ImportError:
        print("Required python packages not found, using direct conversion.", file=sys.stderr)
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
            "Extract all tabular data from this PDF text. For each table found, "
            "return the rows in a structured JSON list format. For example:\n"
            "[\n"
            "  {\"SheetName\": \"Table1\", \"Rows\": [[\"Col1\", \"Col2\"], [\"Val1\", \"Val2\"]]}\n"
            "]\n"
            "Return only the valid JSON array without any markdown formatting wrappers.\n\n"
            + extracted[:18000]
        )
        import re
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
        # Clean up any potential markdown json fences
        text = raw_content
        if text.startswith("```json"):
            text = text[7:]
        if text.startswith("```"):
            text = text[3:]
        if text.endswith("```"):
            text = text[:-3]
        text = text.strip()
        
        tables_data = json.loads(text)
    except Exception as e:
        print(f"OpenRouter API conversion failed: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_xlsx_direct(input_path, output_path)
        return

    try:
        wb = openpyxl.Workbook()
        # Remove default sheet
        default_sheet = wb.active
        wb.remove(default_sheet)
        
        if not isinstance(tables_data, list):
            raise ValueError("Gemini output was not a JSON list.")

        for table_idx, table_info in enumerate(tables_data):
            if not isinstance(table_info, dict):
                continue
            sheet_name = sanitize_sheet_title(table_info.get("SheetName"), f"Table {table_idx + 1}")
            sheet = wb.create_sheet(title=sheet_name)
            
            rows = table_info.get("Rows", [])
            for r_idx, row_vals in enumerate(rows):
                if not isinstance(row_vals, list):
                    continue
                for c_idx, val in enumerate(row_vals):
                    sheet.cell(row=r_idx + 1, column=c_idx + 1, value=sanitize_cell_val(val))
                    
        if not wb.sheetnames:
            wb.create_sheet("Empty Sheet")
            
        wb.save(output_path)
    except Exception as e:
        print(f"Error saving XLSX from Gemini output: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_xlsx_direct(input_path, output_path)

def pdf_to_xlsx_direct(input_path, output_path):
    try:
        import openpyxl
        wb = openpyxl.Workbook()
        # Remove default sheet
        default_sheet = wb.active
        wb.remove(default_sheet)
        
        doc = fitz.open(input_path)
        table_count = 0
        
        for p_idx, page in enumerate(doc):
            tables = page.find_tables()
            for t_idx, table in enumerate(tables):
                table_count += 1
                sheet_name = f"Page{p_idx + 1} Table{t_idx + 1}"
                sheet = wb.create_sheet(title=sheet_name[:30])
                
                rows = table.extract()
                for r_idx, row in enumerate(rows):
                    for c_idx, val in enumerate(row):
                        sheet.cell(row=r_idx + 1, column=c_idx + 1, value=sanitize_cell_val(val))
                        
        if table_count == 0:
            # Fallback: write text to cells row-by-row
            sheet = wb.create_sheet(title="Extracted Text")
            for p_idx, page in enumerate(doc):
                lines = page.get_text().split("\n")
                for l_idx, line in enumerate(lines):
                    sheet.cell(row=l_idx + 1, column=p_idx + 1, value=sanitize_cell_val(line.strip()))
                    
        wb.save(output_path)
        doc.close()
    except Exception as e:
        print(f"Direct PDF to XLSX conversion failed: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python pdf_to_excel.py <input_path> <output_path> [gemini_api_key]", file=sys.stderr)
        sys.exit(1)
        
    in_p = sys.argv[1]
    out_p = sys.argv[2]
    key = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() and sys.argv[3] != "undefined" else ""
    model_name = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4].strip() and sys.argv[4] != "undefined" else "gemini-2.5-flash"

    if key:
        pdf_to_xlsx_gemini(in_p, out_p, key, model_name)
    else:
        pdf_to_xlsx_direct(in_p, out_p)
