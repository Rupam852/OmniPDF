import fitz
import sys
import re
import urllib.request


DEFAULT_A4_CSS = """
<style>
  body {
    font-family: Helvetica, Arial, sans-serif;
    font-size: 11px;
    line-height: 1.55;
    color: #1e293b;
    margin: 36px;
    padding: 0;
  }
  h1, h2, h3, h4 { color: #0f172a; margin-top: 16px; margin-bottom: 8px; }
  p { margin: 0 0 10px 0; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background-color: #f1f5f9; font-weight: bold; }
  pre, code { font-family: monospace; background-color: #f8fafc; padding: 2px 4px; }
</style>
"""


def inject_base_css(raw_html: str) -> str:
    # Strip <script> tags so MuPDF HTML parser stays clean
    raw_html = re.sub(r"<script[\s\S]*?</script>", "", raw_html, flags=re.IGNORECASE)
    lower = raw_html.lower()
    head_idx = lower.find("<head>")
    if head_idx != -1:
        insert_at = head_idx + len("<head>")
        return raw_html[:insert_at] + DEFAULT_A4_CSS + raw_html[insert_at:]
    html_idx = lower.find("<html>")
    if html_idx != -1:
        insert_at = html_idx + len("<html>")
        return raw_html[:insert_at] + f"<head>{DEFAULT_A4_CSS}</head>" + raw_html[insert_at:]
    return f"<html><head>{DEFAULT_A4_CSS}</head><body>{raw_html}</body></html>"


def html_to_pdf(input_path_or_url, output_path, is_url=False):
    try:
        if is_url:
            req = urllib.request.Request(
                input_path_or_url,
                headers={"User-Agent": "Mozilla/5.0 (compatible; OmniPDF/1.0)"},
            )
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw_html = resp.read().decode("utf-8", errors="replace")
        else:
            with open(input_path_or_url, "r", encoding="utf-8", errors="replace") as f:
                raw_html = f.read()

        styled_html = inject_base_css(raw_html)
        doc = fitz.open(stream=styled_html.encode("utf-8"), filetype="html")
        doc.layout(rect=fitz.Rect(0, 0, 595, 842))
        pdf_bytes = doc.convert_to_pdf()
        with open(output_path, "wb") as f:
            f.write(pdf_bytes)
        doc.close()
    except Exception as e:
        print(f"Error converting HTML/URL to PDF: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python html_to_pdf.py <input_path_or_url> <output_path> [--url]", file=sys.stderr)
        sys.exit(1)
    url_mode = len(sys.argv) > 3 and sys.argv[3] == "--url"
    html_to_pdf(sys.argv[1], sys.argv[2], url_mode)
