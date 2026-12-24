import fitz
import sys
import json
import base64

def extract(input_path, render_images=False, max_pages=5):
    doc = fitz.open(input_path)
    texts = []
    images = []
    for idx, page in enumerate(doc):
        txt = page.get_text().strip()
        if txt:
            texts.append(f"--- Page {idx + 1} ---\n{txt}")
        if render_images and idx < max_pages:
            pix = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5))
            images.append(base64.b64encode(pix.tobytes("png")).decode("ascii"))
    doc.close()
    print(json.dumps({"text": "\n\n".join(texts), "images": images}))

if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(1)
    render_imgs = len(sys.argv) > 2 and sys.argv[2] == "images"
    extract(sys.argv[1], render_images=render_imgs)
