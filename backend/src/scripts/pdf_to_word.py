import fitz
import sys
import os

def pdf_to_word_gemini(input_path, output_path, api_key, model_name='openrouter/auto'):
    try:
        import urllib.request
        import json
        import docx
    except ImportError:
        print("Required python packages not found, using direct conversion.", file=sys.stderr)
        pdf_to_word_direct(input_path, output_path)
        return

    try:
        doc_in = fitz.open(input_path)
        extracted = "\n\n".join(page.get_text().strip() for page in doc_in if page.get_text().strip())
        doc_in.close()
        if not extracted:
            pdf_to_word_direct(input_path, output_path)
            return

        import re
        text = None
        last_err = None
        for groq_model in ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"):
            try:
                payload = json.dumps({
                    "model": groq_model,
                    "messages": [
                        {
                            "role": "user",
                            "content": (
                                "Clean up and structure the following extracted PDF text into well-formatted headings, "
                                "paragraphs, and bullet lists. Output only the clean structured text without extra wrapper.\n\n"
                                + extracted[:18000]
                            ),
                        }
                    ],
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
                text = re.sub(r"<think>[\s\S]*?</think>", "", data["choices"][0]["message"]["content"], flags=re.IGNORECASE).strip()
                break
            except Exception as model_err:
                last_err = model_err
                continue
        if text is None:
            raise last_err or RuntimeError("All Groq models failed")
    except Exception as e:
        print(f"OpenRouter API conversion failed: {e}. Falling back to local pdf2docx conversion...", file=sys.stderr)
        pdf_to_word_direct(input_path, output_path)
        return

    # Parse text and write to docx
    try:
        doc = docx.Document()
        lines = text.split("\n")
        for line in lines:
            cleaned = line.strip()
            if not cleaned:
                continue
            if cleaned.startswith("# "):
                doc.add_heading(cleaned[2:], level=1)
            elif cleaned.startswith("## "):
                doc.add_heading(cleaned[3:], level=2)
            elif cleaned.startswith("### "):
                doc.add_heading(cleaned[4:], level=3)
            elif cleaned.startswith("- ") or cleaned.startswith("* "):
                doc.add_paragraph(cleaned[2:], style='List Bullet')
            else:
                doc.add_paragraph(cleaned)
                
        doc.save(output_path)
    except Exception as e:
        print(f"Error saving DOCX from Gemini output: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_word_direct(input_path, output_path)

def pdf_to_word_direct(input_path, output_path):
    try:
        from pdf2docx import Converter
        cv = Converter(input_path)
        cv.convert(output_path, start=0, end=None)
        cv.close()
    except Exception as e:
        print(f"Direct PDF to DOCX conversion failed: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python pdf_to_word.py <input_path> <output_path> [gemini_api_key]", file=sys.stderr)
        sys.exit(1)
        
    in_p = sys.argv[1]
    out_p = sys.argv[2]
    key = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() and sys.argv[3] != "undefined" else ""
    model_name = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4].strip() and sys.argv[4] != "undefined" else "gemini-2.5-flash"

    if key:
        pdf_to_word_gemini(in_p, out_p, key, model_name)
    else:
        pdf_to_word_direct(in_p, out_p)
