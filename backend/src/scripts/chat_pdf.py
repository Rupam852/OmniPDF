import fitz
import sys
import json
import re
import urllib.request


GROQ_MODELS = ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b")


def chat_with_pdf(input_path, api_key, question):
    if not api_key or not api_key.strip():
        print("Error: A Groq API key is required for Chat with PDF.", file=sys.stderr)
        sys.exit(1)
    if not question or not question.strip():
        print("Error: Please enter a question about the PDF.", file=sys.stderr)
        sys.exit(1)

    try:
        doc = fitz.open(input_path)
        extracted = "\n\n".join(
            f"[Page {i + 1}]\n{p.get_text().strip()}"
            for i, p in enumerate(doc)
            if p.get_text().strip()
        )
        doc.close()
        if not extracted:
            print("Error: No selectable text found in PDF. Try OCR PDF first.", file=sys.stderr)
            sys.exit(1)

        prompt = (
            "Answer the user's question accurately based ONLY on the provided PDF content. "
            "Use plain, clear text without Markdown symbols like ** or ##.\n\n"
            f"Question: {question.strip()}\n\n"
            f"PDF Content:\n{extracted[:18000]}"
        )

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
                        "Authorization": f"Bearer {api_key.strip()}",
                        "Content-Type": "application/json",
                        "User-Agent": "Mozilla/5.0 (compatible; OmniPDF/1.0)",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=45) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                raw = data["choices"][0]["message"]["content"]
                cleaned = re.sub(r"<think>[\s\S]*?</think>", "", raw, flags=re.IGNORECASE).strip()
                cleaned = re.sub(r"\*\*(.+?)\*\*", r"\1", cleaned)
                cleaned = re.sub(r"^#{1,6}\s+", "", cleaned, flags=re.MULTILINE)
                print(cleaned)
                return
            except Exception as e:
                last_err = e
                continue
        raise last_err or RuntimeError("All Groq models failed")
    except Exception as e:
        print(f"Error in Chat with PDF: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 4:
        print("Usage: python chat_pdf.py <input> <api_key> <question>", file=sys.stderr)
        sys.exit(1)
    chat_with_pdf(sys.argv[1], sys.argv[2], sys.argv[3])
