import fitz
import sys
import html
import json
import re
import urllib.request


GROQ_MODELS = ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b")


def call_groq(api_key: str, prompt: str) -> str:
    last_err = None
    for model in GROQ_MODELS:
        try:
            payload = json.dumps({
                "model": model,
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
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw = data["choices"][0]["message"]["content"]
            return re.sub(r"<think>[\s\S]*?</think>", "", raw, flags=re.IGNORECASE).strip()
        except Exception as e:
            last_err = e
            continue
    raise last_err or RuntimeError("All Groq models failed")


def translate_pdf(input_path, output_path, api_key, target_lang="Hindi"):
    if not api_key or not api_key.strip():
        print("Error: A Groq API key is required for Translate PDF.", file=sys.stderr)
        sys.exit(1)

    try:
        doc_in = fitz.open(input_path)
        extracted = "\n\n".join(p.get_text().strip() for p in doc_in if p.get_text().strip())
        doc_in.close()
        if not extracted:
            print("Error: No selectable text found in PDF. Try OCR PDF first.", file=sys.stderr)
            sys.exit(1)

        prompt = (
            f"Translate the following document text accurately into {target_lang}. "
            "Preserve paragraph structure and headings. Return ONLY plain translated text "
            "without Markdown symbols like ** or ##.\n\n"
            + extracted[:16000]
        )
        translated = call_groq(api_key.strip(), prompt)

        paragraphs = [p.strip() for p in translated.split("\n\n") if p.strip()]
        body_html = "".join(f"<p>{html.escape(p).replace(chr(10), '<br/>')}</p>" for p in paragraphs)
        full_html = f"""<html><head><style>
        body {{ font-family: 'Noto Sans', Helvetica, Arial, sans-serif; font-size: 11px; line-height: 1.6; color: #1e293b; margin: 36px; }}
        h2 {{ color: #1e3a8a; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 6px; margin-bottom: 14px; font-size: 15px; }}
        p {{ margin: 0 0 11px 0; }}
        </style></head><body>
        <h2>Translated Document ({html.escape(target_lang)})</h2>
        {body_html}
        </body></html>"""

        doc_out = fitz.open(stream=full_html.encode("utf-8"), filetype="html")
        doc_out.layout(rect=fitz.Rect(0, 0, 595, 842))
        pdf_bytes = doc_out.convert_to_pdf()
        with open(output_path, "wb") as f:
            f.write(pdf_bytes)
        doc_out.close()
    except Exception as e:
        print(f"Error translating PDF: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 4:
        print("Usage: python translate_pdf.py <input> <output> <api_key> [target_lang]", file=sys.stderr)
        sys.exit(1)
    lang = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4].strip() else "Hindi"
    translate_pdf(sys.argv[1], sys.argv[2], sys.argv[3], lang)
