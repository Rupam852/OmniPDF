import fitz
import sys
import shutil
import subprocess


def try_ghostscript_pdfa(input_path, output_path):
    """Convert PDF to true ISO PDF/A-2b using Ghostscript if installed."""
    gs = shutil.which("gs") or shutil.which("gswin64c") or shutil.which("gswin32c")
    if not gs:
        return False
    try:
        subprocess.run(
            [
                gs,
                "-dPDFA=2",
                "-dBATCH",
                "-dNOPAUSE",
                "-dNOOUTERSAVE",
                "-sColorConversionStrategy=RGB",
                "-sProcessColorModel=DeviceRGB",
                "-sDEVICE=pdfwrite",
                "-dPDFACompatibilityPolicy=1",
                f"-sOutputFile={output_path}",
                input_path,
            ],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=60,
        )
        return True
    except Exception as e:
        print(f"Ghostscript PDF/A conversion failed, falling back to clean PDF: {e}", file=sys.stderr)
        return False


def pdf_to_pdfa(input_path, output_path):
    if try_ghostscript_pdfa(input_path, output_path):
        return
    try:
        doc = fitz.open(input_path)
        # Fallback: standardize & clean PDF structure
        doc.save(output_path, clean=True, deflate=True, garbage=4)
        doc.close()
    except Exception as e:
        print(f"Error converting to PDF/A: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python pdf_to_pdfa.py <input_path> <output_path>", file=sys.stderr)
        sys.exit(1)
    pdf_to_pdfa(sys.argv[1], sys.argv[2])
