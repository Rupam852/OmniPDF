# ⚡ OmniPDF — Full-Stack PDF & AI Document Suite

<div align="center">

**A full-stack PDF processing suite — Microsoft Fluent 2 Web Client, Material 3 Android App, and Hybrid Cloud API**

[![Vercel Deployment](https://img.shields.io/badge/Live%20Demo-omnipdf--converter.vercel.app-10b981?style=flat-square&logo=vercel)](https://omnipdf-converter.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)
[![React](https://img.shields.io/badge/React-18-61dafb?style=flat-square&logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Flutter](https://img.shields.io/badge/Flutter-Material%203-02569b?style=flat-square&logo=flutter)](https://flutter.dev)
[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=flat-square&logo=nodedotjs)](https://nodejs.org)

</div>

---

## 📖 Overview

**OmniPDF** offers **35+ PDF & AI tools** across a **Microsoft Fluent 2** React web workspace and a **Material Design 3** Flutter Android app. It runs a **Hybrid Cloud Architecture**:
- **Browser-side:** Client-side PDF compression & preview rendering.
- **Lightweight API (Node.js + PyMuPDF):** Merge, split, rotate, protect, unlock, watermark, page numbers, headers/footers, resize, and AI tools.
- **Heavy Docker Worker (LibreOffice + Ghostscript):** Pixel-perfect Word/PowerPoint/Excel-to-PDF, PDF-to-Word/PowerPoint/Excel/JPG, ISO PDF/A-2b, Grayscale, OCR, and Compare.
- **Zero Hardcoded Secrets:** AI features (Summarizer, OCR, Translate, Chat with PDF, PDF-to-Word/PPT/Excel) use **BYOK (Bring Your Own Groq API Key)** entered by the user at runtime.

---

## ✨ Features Directory

### 📂 Organize PDF
* **Merge PDF** — Combine multiple PDFs in any custom order.
* **Split PDF** — Split every page (ZIP), split in half, or extract custom page ranges.
* **Remove Pages** — Delete specific pages or ranges (e.g. `1, 3-5`).
* **Extract Pages** — Export selected page numbers/ranges into a new PDF.
* **Organize PDF** — Reverse or reorder pages with custom index lists.
* **Scan to PDF** — Capture camera scans and compile directly into a PDF.

### ⚙️ Optimize PDF
* **Compress PDF** — In-browser PDF compression (by percentage or exact KB/MB target).
* **Repair PDF** — Fix corrupt PDF cross-reference tables and headers.
* **Grayscale PDF** — Convert color PDFs into print-ready Black & White / Grayscale.
* **OCR PDF (AI)** — Extract text from scanned PDFs with parallel batch processing.

### 🔄 Convert to PDF
* **JPG / PNG to PDF** — Convert multiple images into a single PDF.
* **Word to PDF** — Convert `.docx` / `.doc` with LibreOffice Writer A4 fidelity.
* **PowerPoint to PDF** — Convert `.pptx` / `.ppt` slides with LibreOffice Impress + Office-metric fonts.
* **Excel to PDF** — Convert `.xlsx`, `.xls`, `.xlsm`, `.csv`, `.ods` with Fit-to-1-Page-Wide A4 layout.
* **HTML / URL to PDF** — Convert uploaded `.html` files or live website URLs (`https://...`) to A4 PDF.

### 📤 Convert from PDF
* **PDF to JPG** — Export PDF pages as high-resolution JPEG images (ZIP).
* **PDF to Word** — Convert PDF layouts into editable `.docx` documents.
* **PDF to PowerPoint** — Generate executive 16:9 `.pptx` slides from PDF content.
* **PDF to Excel** — Extract tables into styled `.xlsx` workbooks with numeric types & auto-fit columns.
* **PDF to PDF/A** — Convert to ISO **PDF/A-2b** archival format via Ghostscript.

### ✏️ Edit & Security
* **Sign PDF** — Draw signature on canvas or type cursive signature with position, page range, and date stamp.
* **Header & Footer** — Add custom headers/footers with `{page}` and `{total}` variables.
* **Resize to A4** — Standardize mixed-size pages onto A4 Portrait/Landscape or US Letter.
* **Watermark**, **Rotate PDF**, **Page Numbers**, **Crop PDF**, **Flatten PDF Forms**.
* **Protect PDF (AES-256)**, **Unlock PDF**, **Redact PDF**, **Compare PDF**.

### 🤖 AI PDF Intelligence (Groq BYOK)
* **AI Summarizer** — Executive, Bullet, or Detailed summaries.
* **Translate PDF** — Translate PDF documents into Hindi, Bengali, English, Spanish, French, German, Arabic, or Japanese.
* **Chat with PDF** — Ask questions about any uploaded PDF and get instant answers.

---

## 🚀 Fork & Local Setup Guide

Anyone can fork and build this repository locally without any private credentials.

### Prerequisites
* **Node.js** v18+
* **Python** 3.10+ with `pip`
* **Flutter SDK** 3.x (for the Android app)
* *(Optional)* **Docker** or **LibreOffice + Ghostscript** for full Office/PDF-A rendering

### 1. Clone the Repository
```bash
git clone https://github.com/Rupam852/OmniPDF.git
cd OmniPDF
```

### 2. Backend Setup (`/backend`)
```bash
cd backend
cp .env.example .env
npm install
pip install -r requirements.txt
npm run dev
```
The backend starts at `http://localhost:5000` (health check: `GET /api/status`).

#### Docker Setup (Recommended for Production / Heavy Tools)
`backend/Dockerfile` includes Node.js 20, Python 3, LibreOffice (Writer/Impress/Calc), Office-metric fonts (`Carlito`, `Caladea`, `Liberation2`, `Noto`), and Ghostscript:
```bash
cd backend
docker build -t omnipdf-backend .
docker run -d -p 5000:5000 --name omnipdf-api omnipdf-backend
```

### 3. Frontend Setup (`/frontend`)
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```
To build for production:
```bash
npm run build
```
Environment variables in `frontend/.env`:
- `VITE_API_URL` — Primary backend URL (e.g. `http://localhost:5000/api`)
- `VITE_HEAVY_API_URL` — Optional separate heavy-worker URL (defaults to `VITE_API_URL` if unset)

### 4. Android App Setup (`/mobile`)
```bash
cd mobile
flutter pub get
flutter analyze
flutter build apk --release
```
*(Note: To point a forked mobile build at your own backend, update `kRenderBaseUrl` and `kInstaBoxBaseUrl` at the top of `mobile/lib/main.dart`.)*

---

## 📧 Contact & Support

* **Website**: [omnipdf-converter.vercel.app](https://omnipdf-converter.vercel.app)
* **Issues**: [GitHub Issues](https://github.com/Rupam852/OmniPDF/issues)
* **Support Email**: rupambairagya08@gmail.com

---

<div align="center">

© 2026 OmniPDF — Built with React, TypeScript, Node.js, Python & Flutter

</div>
