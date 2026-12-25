import fitz
import sys


PAGE_SIZES = {
    "a4-portrait": (595.0, 842.0),
    "a4-landscape": (842.0, 595.0),
    "letter-portrait": (612.0, 792.0),
    "letter-landscape": (792.0, 612.0),
}


def resize_pdf(input_path, output_path, target_size="a4-portrait"):
    try:
        target_w, target_h = PAGE_SIZES.get(target_size, (595.0, 842.0))
        src = fitz.open(input_path)
        if len(src) == 0:
            print("Error: Empty PDF document.", file=sys.stderr)
            sys.exit(1)

        out = fitz.open()
        for idx, page in enumerate(src):
            new_page = out.new_page(width=target_w, height=target_h)
            s_rect = page.rect
            scale = min(target_w / s_rect.width, target_h / s_rect.height)
            drawn_w = s_rect.width * scale
            drawn_h = s_rect.height * scale
            x0 = (target_w - drawn_w) / 2
            y0 = (target_h - drawn_h) / 2
            dest_rect = fitz.Rect(x0, y0, x0 + drawn_w, y0 + drawn_h)
            new_page.show_pdf_page(dest_rect, src, idx)

        out.save(output_path, clean=True, deflate=True)
        out.close()
        src.close()
    except Exception as e:
        print(f"Error resizing PDF: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python resize_pdf.py <input> <output> [target_size]", file=sys.stderr)
        sys.exit(1)
    size_arg = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() else "a4-portrait"
    resize_pdf(sys.argv[1], sys.argv[2], size_arg)
