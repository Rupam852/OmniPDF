import fitz
import sys
import os
from datetime import datetime


def get_target_pages(doc, pages_mode: str):
    total = len(doc)
    if total == 0:
        return []
    if pages_mode == "all":
        return list(range(total))
    if pages_mode == "first":
        return [0]
    return [total - 1]


def sign_pdf(
    input_path,
    output_path,
    signature_text,
    signature_image_path,
    position="bottom-right",
    pages_mode="last",
    include_date="true",
):
    try:
        doc = fitz.open(input_path)
        if len(doc) == 0:
            print("Error: Empty PDF document.", file=sys.stderr)
            sys.exit(1)

        show_date = str(include_date).lower() in ("true", "1", "yes")
        date_str = datetime.now().strftime("%d %b %Y")
        target_indices = get_target_pages(doc, pages_mode)

        box_w = 210
        box_h = 86 if show_date else 72
        margin = 24

        for p_idx in target_indices:
            page = doc[p_idx]
            rect = page.rect

            if position == "bottom-left":
                x0 = margin
            elif position == "bottom-center":
                x0 = max(margin, (rect.width - box_w) / 2)
            else:
                x0 = max(margin, rect.width - box_w - margin)

            y0 = max(margin, rect.height - box_h - margin)
            x1 = x0 + box_w
            y1 = y0 + box_h

            # Subtle executive signature card
            card_rect = fitz.Rect(x0, y0, x1, y1)
            page.draw_rect(card_rect, color=(0.82, 0.85, 0.90), fill=(0.985, 0.99, 1.0), width=0.75)

            has_img = (
                signature_image_path
                and os.path.exists(signature_image_path)
                and os.path.getsize(signature_image_path) > 0
            )
            line_y = y0 + 46

            if has_img:
                img_rect = fitz.Rect(x0 + 12, y0 + 6, x1 - 12, line_y - 3)
                page.insert_image(img_rect, filename=signature_image_path, keep_proportion=True)
            else:
                sig_display = (signature_text or "OmniPDF User").strip()
                sig_rect = fitz.Rect(x0 + 10, y0 + 10, x1 - 10, line_y - 2)
                page.insert_textbox(
                    sig_rect,
                    sig_display,
                    fontsize=18,
                    fontname="tiit",
                    align=fitz.TEXT_ALIGN_CENTER,
                    color=(0.06, 0.09, 0.16),
                )

            # Signature baseline rule
            page.draw_line(
                fitz.Point(x0 + 14, line_y),
                fitz.Point(x1 - 14, line_y),
                color=(0.58, 0.64, 0.72),
                width=0.75,
            )

            # Metadata footer below line
            signer_label = (signature_text or "Verified Signer").strip()
            meta_text = f"Signed by {signer_label}"
            if show_date:
                meta_text += f"\nDate: {date_str}"

            meta_rect = fitz.Rect(x0 + 10, line_y + 3, x1 - 10, y1 - 3)
            page.insert_textbox(
                meta_rect,
                meta_text,
                fontsize=8,
                fontname="helv",
                align=fitz.TEXT_ALIGN_CENTER,
                color=(0.28, 0.33, 0.41),
            )

        doc.save(output_path, clean=True, deflate=True)
        doc.close()
    except Exception as e:
        print(f"Error signing PDF: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(
            "Usage: python sign.py <input_path> <output_path> [signature_text] [signature_image_path] [position] [pages_mode] [include_date]",
            file=sys.stderr,
        )
        sys.exit(1)

    in_p = sys.argv[1]
    out_p = sys.argv[2]
    sig_text = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() else "OmniPDF User"
    sig_img = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4].strip() and sys.argv[4] != "undefined" else ""
    pos = sys.argv[5] if len(sys.argv) > 5 and sys.argv[5].strip() else "bottom-right"
    pg_mode = sys.argv[6] if len(sys.argv) > 6 and sys.argv[6].strip() else "last"
    inc_date = sys.argv[7] if len(sys.argv) > 7 and sys.argv[7].strip() else "true"

    sign_pdf(in_p, out_p, sig_text, sig_img, pos, pg_mode, inc_date)
