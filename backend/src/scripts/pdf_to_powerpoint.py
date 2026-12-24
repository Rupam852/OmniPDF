import fitz
import sys
import os

def pdf_to_pptx_gemini(input_path, output_path, api_key, model_name='openrouter/auto'):
    try:
        import urllib.request
        import json
        import pptx
    except ImportError:
        print("Required python packages not found, using direct conversion.", file=sys.stderr)
        pdf_to_pptx_direct(input_path, output_path)
        return

    try:
        doc_in = fitz.open(input_path)
        extracted = "\n\n".join(page.get_text().strip() for page in doc_in if page.get_text().strip())
        doc_in.close()
        if not extracted:
            pdf_to_pptx_direct(input_path, output_path)
            return

        prompt = (
            "Analyze this PDF content and structure it as a slide-by-slide presentation outline. "
            "For each slide, output the slide title followed by bullet points. Format it clearly like:\n"
            "Slide 1 Title\n- point 1\n- point 2\n\nSlide 2 Title\n- point 1\n- point 2\n\n"
            + extracted[:18000]
        )
        import re
        text = None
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
                text = re.sub(r"<think>[\s\S]*?</think>", "", data["choices"][0]["message"]["content"], flags=re.IGNORECASE).strip()
                break
            except Exception as model_err:
                last_err = model_err
                continue
        if text is None:
            raise last_err or RuntimeError("All Groq models failed")
    except Exception as e:
        print(f"OpenRouter API conversion failed: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_pptx_direct(input_path, output_path)
        return

    try:
        prs = pptx.Presentation()
        # Set slide size to widescreen 16:9
        prs.slide_width = pptx.util.Inches(13.333)
        prs.slide_height = pptx.util.Inches(7.5)
        
        slides_raw = text.split("\n\n")
        for slide_data in slides_raw:
            lines = [l.strip() for l in slide_data.split("\n") if l.strip()]
            if not lines:
                continue
                
            title = lines[0]
            if title.lower().startswith("slide "):
                # Trim e.g., "Slide 1: Title"
                title_parts = title.split(":", 1)
                if len(title_parts) > 1:
                    title = title_parts[1].strip()
                else:
                    # check space
                    parts_space = title.split(" ", 2)
                    if len(parts_space) > 2:
                        title = parts_space[2].strip()
            
            slide_layout = prs.slide_layouts[1] # Title and Content
            slide = prs.slides.add_slide(slide_layout)
            slide.shapes.title.text = title
            
            tf = slide.placeholders[1].text_frame
            tf.clear()
            
            for point in lines[1:]:
                if point.startswith("- ") or point.startswith("* "):
                    p = tf.add_paragraph()
                    p.text = point[2:]
                    p.level = 0
                else:
                    p = tf.add_paragraph()
                    p.text = point
                    p.level = 1
                    
        prs.save(output_path)
    except Exception as e:
        print(f"Error saving PPTX from Gemini output: {e}. Falling back to direct conversion...", file=sys.stderr)
        pdf_to_pptx_direct(input_path, output_path)

def pdf_to_pptx_direct(input_path, output_path):
    try:
        import pptx
        prs = pptx.Presentation()
        prs.slide_width = pptx.util.Inches(10)
        prs.slide_height = pptx.util.Inches(7.5)
        
        doc = fitz.open(input_path)
        for idx, page in enumerate(doc):
            text = page.get_text().strip()
            lines = [l.strip() for l in text.split("\n") if l.strip()]
            
            slide_layout = prs.slide_layouts[1] # Title and Content
            slide = prs.slides.add_slide(slide_layout)
            
            if lines:
                slide.shapes.title.text = lines[0]
                tf = slide.placeholders[1].text_frame
                tf.clear()
                for line in lines[1:10]: # limit to 10 lines to avoid overflow
                    p = tf.add_paragraph()
                    p.text = line
                    p.level = 0
            else:
                slide.shapes.title.text = f"Slide {idx + 1}"
                
        prs.save(output_path)
        doc.close()
    except Exception as e:
        print(f"Direct PDF to PPTX conversion failed: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python pdf_to_powerpoint.py <input_path> <output_path> [gemini_api_key]", file=sys.stderr)
        sys.exit(1)
        
    in_p = sys.argv[1]
    out_p = sys.argv[2]
    key = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() and sys.argv[3] != "undefined" else ""
    model_name = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4].strip() and sys.argv[4] != "undefined" else "gemini-2.5-flash"

    if key:
        pdf_to_pptx_gemini(in_p, out_p, key, model_name)
    else:
        pdf_to_pptx_direct(in_p, out_p)
