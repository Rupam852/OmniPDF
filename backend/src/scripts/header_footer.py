import fitz
import sys


def add_header_footer(input_path, output_path, header_text="", footer_text="", font_size=10):
    try:
        doc = fitz.open(input_path)
        total = len(doc)
        if total == 0:
            print("Error: Empty PDF document.", file=sys.stderr)
            sys.exit(1)

        size = max(7, min(18, int(font_size)))
        for idx, page in enumerate(doc, start=1):
            rect = page.rect
            if header_text.strip():
                h_str = header_text.replace("{page}", str(idx)).replace("{total}", str(total))
                h_rect = fitz.Rect(36, 14, rect.width - 36, 36)
                page.insert_textbox(
                    h_rect,
                    h_str,
                    fontsize=size,
                    fontname="helv",
                    align=fitz.TEXT_ALIGN_CENTER,
                    color=(0.35, 0.40, 0.48),
                )
            if footer_text.strip():
                f_str = footer_text.replace("{page}", str(idx)).replace("{total}", str(total))
                f_rect = fitz.Rect(36, rect.height - 32, rect.width - 36, rect.height - 10)
                page.insert_textbox(
                    f_rect,
                    f_str,
                    fontsize=size,
                    fontname="helv",
                    align=fitz.TEXT_ALIGN_CENTER,
                    color=(0.35, 0.40, 0.48),
                )

        doc.save(output_path, clean=True, deflate=True)
        doc.close()
    except Exception as e:
        print(f"Error adding header/footer: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python header_footer.py <input> <output> [header] [footer] [font_size]", file=sys.stderr)
        sys.exit(1)
    hdr = sys.argv[3] if len(sys.argv) > 3 else ""
    ftr = sys.argv[4] if len(sys.argv) > 4 else ""
    fsize = sys.argv[5] if len(sys.argv) > 5 and sys.argv[5].isdigit() else 10
    add_header_footer(sys.argv[1], sys.argv[2], hdr, ftr, fsize)
