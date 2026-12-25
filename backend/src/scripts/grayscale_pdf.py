import fitz
import sys
import shutil
import subprocess


def try_gs_grayscale(input_path, output_path):
    gs = shutil.which("gs") or shutil.which("gswin64c") or shutil.which("gswin32c")
    if not gs:
        return False
    try:
        subprocess.run(
            [
                gs,
                "-sDEVICE=pdfwrite",
                "-sColorConversionStrategy=Gray",
                "-dProcessColorModel=/DeviceGray",
                "-dCompatibilityLevel=1.4",
                "-dNOPAUSE",
                "-dBATCH",
                f"-sOutputFile={output_path}",
                input_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=60,
        )
        return True
    except Exception:
        return False


def grayscale_pdf(input_path, output_path):
    if try_gs_grayscale(input_path, output_path):
        return
    try:
        src = fitz.open(input_path)
        out = fitz.open()
        for page in src:
            pix = page.get_pixmap(dpi=150, colorspace=fitz.csGRAY)
            new_page = out.new_page(width=page.rect.width, height=page.rect.height)
            new_page.insert_image(new_page.rect, stream=pix.tobytes("png"))
        out.save(output_path, clean=True, deflate=True)
        out.close()
        src.close()
    except Exception as e:
        print(f"Error converting PDF to grayscale: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python grayscale_pdf.py <input> <output>", file=sys.stderr)
        sys.exit(1)
    grayscale_pdf(sys.argv[1], sys.argv[2])
