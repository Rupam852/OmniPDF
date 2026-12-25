import 'regenerator-runtime/runtime';
import { Router, Response } from 'express';
import multer from 'multer';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  PDFDocument,
  rgb,
  degrees,
  PDFName,
  PDFDict,
  PDFStream,
  StandardFonts,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import https from 'https';
import { AuthenticatedRequest } from '../middleware/auth';
import { processingLimiter, aiLimiter } from '../middleware/rateLimiter';
import { incrementActiveJobs, decrementActiveJobs } from '../utils/queueState';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';

const execFileAsync = promisify(execFile);

async function runPythonScript(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const pythonCmd = process.env.PYTHON_PATH || 'python';
  const pathSeparator = process.platform === 'win32' ? ';' : ':';
  const pythonPackagesPath = path.resolve(path.join(__dirname, '../../python_packages'));
  const customEnv = {
    ...process.env,
    PYTHONPATH: process.env.PYTHONPATH 
      ? `${pythonPackagesPath}${pathSeparator}${process.env.PYTHONPATH}` 
      : pythonPackagesPath
  };

  try {
    return await execFileAsync(pythonCmd, args, { env: customEnv, timeout: 60000 });
  } catch (err: any) {
    if (process.env.PYTHON_PATH) {
      throw err;
    }
    if (err.code === 'ENOENT' && pythonCmd === 'python') {
      try {
        return await execFileAsync('python3', args, { env: customEnv, timeout: 60000 });
      } catch (err3: any) {
        throw new Error(`Failed to execute Python script. Tried 'python' and 'python3'. Details: ${err3.message}`);
      }
    }
    throw err;
  }
}

const router = Router();

// Allowed MIME types — reject anything else (exe, sh, zip, etc.)
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/tiff',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/html',
  'text/plain',
]);

// Configure multer for file storage in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB limit
  },
  fileFilter: (_req, file, cb) => {
    // Check by MIME type first
    if (ALLOWED_MIMES.has(file.mimetype)) {
      cb(null, true);
      return;
    }

    // Fallback to file extension check (e.g. for Flutter/mobile uploads which may default to application/octet-stream)
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowedExtensions = [
      '.pdf', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.tiff', '.tif',
      '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.html', '.htm', '.txt'
    ];

    if (allowedExtensions.includes(ext)) {
      // Correct the mimetype if it was sent as generic application/octet-stream
      if (file.mimetype === 'application/octet-stream') {
        const mimeMap: Record<string, string> = {
          '.pdf': 'application/pdf',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.tiff': 'image/tiff',
          '.tif': 'image/tiff',
          '.doc': 'application/msword',
          '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          '.xls': 'application/vnd.ms-excel',
          '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          '.ppt': 'application/vnd.ms-powerpoint',
          '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          '.html': 'text/html',
          '.htm': 'text/html',
          '.txt': 'text/plain'
        };
        file.mimetype = mimeMap[ext] || file.mimetype;
      }
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type "${file.mimetype}". Only PDF, images, and Office documents are accepted.`));
    }
  },
});

// Apply rate limiting specifically for processing endpoints
router.use(processingLimiter);

// Track active processing jobs for frontend queue awareness
router.use((req, res, next) => {
  if (req.path === '/log') {
    next();
    return;
  }
  incrementActiveJobs();
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      decrementActiveJobs();
    }
  };
  res.on('finish', release);
  res.on('close', release);
  next();
});

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Loads a PDFDocument safely, returning a friendly error on parse failure.
 */
async function loadPdf(buffer: Buffer): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch (err: any) {
    throw new Error(
      `Failed to parse the PDF file. It may be corrupted or password-protected. Details: ${err.message}`
    );
  }
}

const GROQ_MODEL_CHAIN = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
];
const DEFAULT_GROQ_MODEL = GROQ_MODEL_CHAIN[0];

function cleanAiPlainText(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^#{1,6}\s+/gm, '')       // Strip markdown headings (#, ##, ###)
    .replace(/\*\*\*(.*?)\*\*\*/g, '$1') // Strip ***bold italic***
    .replace(/\*\*(.*?)\*\*/g, '$1')     // Strip **bold**
    .replace(/\*(.*?)\*/g, '$1')         // Strip *italic*
    .replace(/__(.*?)__/g, '$1')         // Strip __underline__
    .replace(/`{1,3}([^`]+)`{1,3}/g, '$1') // Strip inline/block backticks
    .replace(/^\s*[-*]\s+/gm, '• ')      // Convert markdown list markers to clean bullet
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function callGroq(apiKey: string, messages: any[]): Promise<string> {
  let lastError: Error | null = null;

  for (const model of GROQ_MODEL_CHAIN) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model, messages }),
      });

      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        const errMsg = data?.error?.message || data?.message || `Groq API error (HTTP ${response.status})`;
        // If auth failed (401/403), don't retry other models with a bad key
        if (response.status === 401 || response.status === 403) {
          throw new Error(errMsg);
        }
        lastError = new Error(errMsg);
        console.warn(`[Groq] Model ${model} failed (${response.status}): ${errMsg}. Trying fallback...`);
        continue;
      }

      const content = data?.choices?.[0]?.message?.content;
      if (!content) {
        lastError = new Error(`Groq model ${model} returned an empty response.`);
        continue;
      }
      const raw = typeof content === 'string' ? content : JSON.stringify(content);
      return cleanAiPlainText(raw);
    } catch (err: any) {
      if (err?.message?.toLowerCase().includes('invalid api key')) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      console.warn(`[Groq] Model ${model} error: ${lastError.message}. Trying fallback...`);
    }
  }

  throw lastError || new Error('All Groq models failed.');
}

/**
 * Runs async work over items in bounded parallel batches, preserving order.
 */
async function mapInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkResults = await Promise.all(
      chunk.map((item, offset) => worker(item, i + offset))
    );
    chunkResults.forEach((res, offset) => {
      results[i + offset] = res;
    });
  }
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// UNICODE FONT LOADER & CACHING FOR PDF TRANSLATION
// ─────────────────────────────────────────────────────────────────────────────

const languageFontUrls: Record<string, string> = {
  'Hindi': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf',
  'Marathi': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf',
  'Bengali': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansBengali/NotoSansBengali-Regular.ttf',
  'Assamese': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansBengali/NotoSansBengali-Regular.ttf',
  'Telugu': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansTelugu/NotoSansTelugu-Regular.ttf',
  'Tamil': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansTamil/NotoSansTamil-Regular.ttf',
  'Gujarati': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansGujarati/NotoSansGujarati-Regular.ttf',
  'Urdu': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansArabic/NotoSansArabic-Regular.ttf',
  'Arabic': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansArabic/NotoSansArabic-Regular.ttf',
  'Kannada': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansKannada/NotoSansKannada-Regular.ttf',
  'Odia': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansOriya/NotoSansOriya-Regular.ttf',
  'Malayalam': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansMalayalam/NotoSansMalayalam-Regular.ttf',
  'Punjabi': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSansGurmukhi/NotoSansGurmukhi-Regular.ttf',
  'Chinese (Simplified)': 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf',
  'Chinese (Traditional)': 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/TraditionalChinese/NotoSansCJKtc-Regular.otf',
  'Japanese': 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/Japanese/NotoSansCJKjp-Regular.otf',
  'Korean': 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/OTF/Korean/NotoSansCJKkr-Regular.otf',
  'Russian': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf',
  'Vietnamese': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf',
  'Polish': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf',
  'Turkish': 'https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf',
};

const fontCache: Record<string, Promise<Buffer>> = {};

function downloadFont(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      // Follow HTTP redirects (301, 302)
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        resolve(downloadFont(response.headers.location));
        return;
      }
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download font: Status Code ${response.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        resolve(Buffer.concat(chunks));
      });
    });
    request.on('error', (err) => reject(err));
  });
}

function getFontBuffer(language: string): Promise<Buffer> {
  const url = languageFontUrls[language];
  if (!url) {
    return Promise.reject(new Error(`No font URL mapped for language: ${language}`));
  }
  if (!fontCache[language]) {
    console.log(`[Font Loader] Fetching font for ${language} from ${url}`);
    fontCache[language] = downloadFont(url).catch((err) => {
      // Clear cache on error so subsequent requests can retry download
      delete fontCache[language];
      throw err;
    });
  }
  return fontCache[language];
}

/**
 * Wraps text to fit within maxWidth characters per line (rough approximation).
 * Handles long character streams (like CJK or long words/links) safely by character wrapping.
 */
function wrapText(text: string, maxCharsPerLine: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let currentLine = '';
    for (const word of words) {
      if (word.length > maxCharsPerLine) {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = '';
        }
        let remaining = word;
        while (remaining.length > maxCharsPerLine) {
          lines.push(remaining.substring(0, maxCharsPerLine));
          remaining = remaining.substring(maxCharsPerLine);
        }
        currentLine = remaining;
      } else {
        const test = currentLine ? `${currentLine} ${word}` : word;
        if (test.length > maxCharsPerLine) {
          if (currentLine) lines.push(currentLine);
          currentLine = word;
        } else {
          currentLine = test;
        }
      }
    }
    if (currentLine) lines.push(currentLine);
  }
  return lines;
}

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7E]/g, '?');
}

/**
 * Creates a multi-page PDF from plain text.
 */
async function createSafeFallbackPdf(title: string): Promise<string> {
  try {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const page = pdfDoc.addPage([595, 842]);
    page.drawText(title, { x: 50, y: 750, size: 14, font, color: rgb(0.1, 0.4, 0.8) });
    page.drawText('This document contains Unicode characters (e.g., Bengali, Hindi, CJK, Arabic)', { x: 50, y: 700, size: 11, font, color: rgb(0.2, 0.2, 0.2) });
    page.drawText('that cannot be encoded in standard PDF Helvetica fonts.', { x: 50, y: 680, size: 11, font, color: rgb(0.2, 0.2, 0.2) });
    page.drawText('Please view and copy the full, formatted translation directly from the app screen.', { x: 50, y: 650, size: 11, font, color: rgb(0.1, 0.5, 0.2) });
    const bytes = await pdfDoc.save();
    return Buffer.from(bytes).toString('base64');
  } catch (e) {
    console.error('Failed to create safe fallback PDF:', e);
    return '';
  }
}

/**
 * Creates a multi-page PDF from plain text, optionally embedding a custom font for target script.
 */
async function createPdfFromText(text: string, title: string, language?: string): Promise<string> {
  try {
    const pdfDoc = await PDFDocument.create();
    
    // Register fontkit to support dynamic OTF/TTF loading
    pdfDoc.registerFontkit(fontkit);

    let font;
    if (language && languageFontUrls[language]) {
      try {
        console.log(`[createPdfFromText] Embedding custom font for ${language}`);
        const fontBuffer = await getFontBuffer(language);
        font = await pdfDoc.embedFont(fontBuffer);
      } catch (err) {
        console.error(`[createPdfFromText] Failed to load custom font for ${language}, falling back to Helvetica:`, err);
        font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      }
    } else {
      font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    }

    const titleFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageWidth = 595; // A4
    const pageHeight = 842;
    const margin = 50;
    const contentWidth = pageWidth - margin * 2;
    const fontSize = 11;
    const titleFontSize = 14;
    const lineHeight = 18;

    const wrappedLines = wrapText(text, Math.floor(contentWidth / 6.5));

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    // Draw title
    page.drawText(title, {
      x: margin,
      y,
      size: titleFontSize,
      font: titleFont,
      color: rgb(0.1, 0.4, 0.8),
    });
    y -= lineHeight * 2;

    for (const line of wrappedLines) {
      if (y < margin + lineHeight) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      if (line) {
        const cleanLine = line.replace(/\r/g, '').replace(/\t/g, '  ');
        try {
          page.drawText(cleanLine, {
            x: margin,
            y,
            size: fontSize,
            font,
            color: rgb(0.1, 0.1, 0.1),
          });
        } catch (e) {
          // Replace non-WinAnsi characters with '?' to prevent encoding crashes
          const sanitizedLine = sanitizeWinAnsi(cleanLine);
          page.drawText(sanitizedLine, {
            x: margin,
            y,
            size: fontSize,
            font,
            color: rgb(0.1, 0.1, 0.1),
          });
        }
      }
      y -= lineHeight;
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes).toString('base64');
  } catch (globalError) {
    console.error('[createPdfFromText] Failed, generating safe fallback PDF:', globalError);
    return await createSafeFallbackPdf(title);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/merge
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/merge',
  upload.array('files'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const files = req.files as Express.Multer.File[];

    if (!files || files.length < 2) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'At least two PDF files are required for merging.',
      });
      return;
    }

    try {
      console.log(`[Merge PDF] Merging ${files.length} files`);
      const mergedPdf = await PDFDocument.create();
      const loadedPdfs = await mapInBatches(files, 3, (file) => loadPdf(file.buffer));

      for (const pdf of loadedPdfs) {
        const indices = pdf.getPageIndices();
        const copiedPages = await mergedPdf.copyPages(pdf, indices);
        copiedPages.forEach((page) => mergedPdf.addPage(page));
      }

      const bytes = await mergedPdf.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `${files.length} PDF files merged successfully.`,
        fileData: base64,
        fileName: `merged_${Date.now()}.pdf`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Merge PDF] Error:', error);
      res.status(500).json({
        error: 'Processing Failed',
        message: error.message || 'Failed to merge PDF files.',
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/split
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/split',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    // splitMode: 'all' = one PDF per page, 'range' = use pageRanges param
    const splitMode: string = req.body.splitMode || 'all';
    // pageRanges: comma-separated page numbers or ranges, e.g. "1-3,5,7-9" (1-indexed)
    const pageRangesRaw: string = req.body.pageRanges || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const totalPages = pdfDoc.getPageCount();
      console.log(`[Split PDF] ${totalPages} pages, mode=${splitMode}`);

      if (totalPages === 0) {
        res.status(400).json({ error: 'Bad Request', message: 'The PDF has no pages.' });
        return;
      }

      // Parse page ranges helper
      const parsePageRanges = (raw: string, total: number): number[][] => {
        if (!raw.trim()) {
          // Default: split every page individually
          return Array.from({ length: total }, (_, i) => [i]);
        }
        const groups: number[][] = [];
        for (const part of raw.split(',')) {
          const trimmed = part.trim();
          if (!trimmed) continue;
          if (trimmed.includes('-')) {
            const [startStr, endStr] = trimmed.split('-');
            const start = Math.max(1, parseInt(startStr, 10));
            const end = Math.min(total, parseInt(endStr, 10));
            if (start <= end) {
              groups.push(Array.from({ length: end - start + 1 }, (_, i) => start - 1 + i));
            }
          } else {
            const pg = parseInt(trimmed, 10);
            if (pg >= 1 && pg <= total) {
              groups.push([pg - 1]);
            }
          }
        }
        if (groups.length === 0) {
          return Array.from({ length: total }, (_, i) => [i]);
        }
        return groups;
      };

      let groups: number[][];
      if (splitMode === 'half') {
        const half = Math.ceil(totalPages / 2);
        groups = [
          Array.from({ length: half }, (_, i) => i),
          Array.from({ length: totalPages - half }, (_, i) => i + half),
        ].filter((g) => g.length > 0);
      } else if (splitMode === 'range' && pageRangesRaw) {
        groups = parsePageRanges(pageRangesRaw, totalPages);
      } else {
        // Default: one page per file
        groups = Array.from({ length: totalPages }, (_, i) => [i]);
      }

      const resultFiles: { fileName: string; fileData: string; downloadUrl?: string }[] = [];

      for (let gi = 0; gi < groups.length; gi++) {
        const pageIndices = groups[gi];
        if (pageIndices.length === 0) continue;
        const partPdf = await PDFDocument.create();
        const copied = await partPdf.copyPages(pdfDoc, pageIndices);
        copied.forEach((p) => partPdf.addPage(p));
        const bytes = await partPdf.save();
        const b64 = Buffer.from(bytes).toString('base64');
        const baseName = (file.originalname || 'document.pdf').replace(/\.pdf$/i, '');
        const partName = pageIndices.length === 1 && groups.length === 1
          ? `${baseName}_page${pageIndices[0] + 1}.pdf`
          : groups.length === 1
          ? `${baseName}_pages${pageIndices[0] + 1}-${pageIndices[pageIndices.length - 1] + 1}.pdf`
          : `${baseName}_part${gi + 1}_pages${pageIndices[0] + 1}-${pageIndices[pageIndices.length - 1] + 1}.pdf`;
        resultFiles.push({
          fileName: partName,
          fileData: b64,
          downloadUrl: `data:application/pdf;base64,${b64}`,
        });
      }

      res.status(200).json({
        success: true,
        message: `PDF split into ${resultFiles.length} part(s) successfully.`,
        files: resultFiles,
      });
    } catch (error: any) {
      console.error('[Split PDF] Error:', error);
      res.status(500).json({ error: 'Server Error', message: error.message || 'Failed to split PDF.' });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/compress
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/compress',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const targetSizeInput = parseFloat(req.body.targetSize || '500');
    const targetUnit = (req.body.targetUnit || 'KB').toUpperCase();

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const targetBytes =
      targetUnit === 'MB' ? targetSizeInput * 1024 * 1024 : targetSizeInput * 1024;

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      console.log(
        `[Compress PDF] Original: ${file.size} bytes, Target: ${targetSizeInput} ${targetUnit} (${targetBytes} bytes)`
      );

      await fs.promises.writeFile(inputTempPath, file.buffer);

      const scriptPath = path.join(__dirname, '../scripts/compress.py');
      console.log(`[Compress PDF] Running python compression script: ${scriptPath}`);

      await runPythonScript( [
        scriptPath,
        inputTempPath,
        outputTempPath,
        targetSizeInput.toString(),
        targetUnit,
      ]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Python compression script did not generate output file.');
      }

      const compressedBytes = await fs.promises.readFile(outputTempPath);
      console.log(`[Compress PDF] Successfully compressed file from python script: ${compressedBytes.length} bytes`);

      const base64 = compressedBytes.toString('base64');
      const originalKB = (file.size / 1024).toFixed(1);
      const compressedKB = (compressedBytes.length / 1024).toFixed(1);
      const reduction = (((file.size - compressedBytes.length) / file.size) * 100).toFixed(1);

      res.status(200).json({
        success: true,
        message: `Compressed from ${originalKB} KB → ${compressedKB} KB (${reduction}% reduction). Target was ${targetSizeInput} ${targetUnit}.`,
        originalSize: file.size,
        compressedSize: compressedBytes.length,
        targetSize: targetBytes,
        fileData: base64,
        fileName: `compressed_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Compress PDF] Error:', error);
      res.status(500).json({
        error: 'Processing Failed',
        message: error.message || 'Failed to compress PDF.',
      });
    } finally {
      try {
        if (fs.existsSync(inputTempPath)) {
          fs.unlinkSync(inputTempPath);
        }
        if (fs.existsSync(outputTempPath)) {
          fs.unlinkSync(outputTempPath);
        }
      } catch (cleanupErr) {
        console.error('[Compress PDF] Temp file cleanup error:', cleanupErr);
      }
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/protect
// NOTE: pdf-lib does NOT support AES/RC4 password encryption.
// We add a visible protection stamp on every page as a deterrent.
// For real password protection, an external binary (Ghostscript/qpdf) is needed.
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/protect',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const password = req.body.password || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }
    if (!password.trim()) {
      res.status(400).json({ error: 'Bad Request', message: 'Password is required to protect the PDF.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      console.log(`[Protect PDF] Protecting ${file.size}-byte file`);
      await fs.promises.writeFile(inputTempPath, file.buffer);

      const scriptPath = path.join(__dirname, '../scripts/protect.py');
      await runPythonScript( [
        scriptPath,
        inputTempPath,
        outputTempPath,
        password,
      ]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Python protect script did not generate output file.');
      }

      const protectedBytes = await fs.promises.readFile(outputTempPath);
      const base64 = protectedBytes.toString('base64');

      res.status(200).json({
        success: true,
        message: 'PDF protected with password encryption successfully.',
        fileData: base64,
        fileName: `protected_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Protect PDF] Error:', error);
      res.status(500).json({
        error: 'Protect Failed',
        message: error.message || 'Failed to protect/encrypt PDF.',
      });
    } finally {
      try {
        if (fs.existsSync(inputTempPath)) {
          fs.unlinkSync(inputTempPath);
        }
        if (fs.existsSync(outputTempPath)) {
          fs.unlinkSync(outputTempPath);
        }
      } catch (cleanupErr) {
        console.error('[Protect PDF] Temp file cleanup error:', cleanupErr);
      }
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/rotate
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/rotate',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    // angle: 90 | 180 | 270 (default 90)
    const angle = parseInt(req.body.angle || '90', 10);
    // pages: 'all' | comma-separated 1-indexed page numbers e.g. '1,3,5'
    const pagesParam: string = req.body.pages || 'all';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const validAngles = [90, 180, 270];
    if (!validAngles.includes(angle)) {
      res.status(400).json({ error: 'Bad Request', message: `Invalid angle. Must be one of: ${validAngles.join(', ')}.` });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const pages = pdfDoc.getPages();
      const totalPages = pages.length;

      // Determine which pages to rotate
      let pageIndices: number[];
      if (pagesParam === 'all') {
        pageIndices = pages.map((_, i) => i);
      } else {
        pageIndices = pagesParam
          .split(',')
          .map((s) => parseInt(s.trim(), 10) - 1)
          .filter((i) => i >= 0 && i < totalPages);
      }

      console.log(`[Rotate PDF] Rotating ${pageIndices.length}/${totalPages} pages by ${angle}°`);

      for (const idx of pageIndices) {
        const page = pages[idx];
        const currentAngle = page.getRotation().angle;
        page.setRotation(degrees((currentAngle + angle) % 360));
      }

      const bytes = await pdfDoc.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Rotated ${pageIndices.length} page(s) by ${angle}° successfully.`,
        fileData: base64,
        fileName: `rotated_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Rotate PDF] Error:', error);
      res.status(500).json({
        error: 'Processing Failed',
        message: error.message || 'Failed to rotate PDF.',
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/watermark
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/watermark',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const watermarkText = (req.body.watermarkText || 'OmniPDF').trim() || 'OmniPDF';
    const opacity = Math.min(1, Math.max(0.05, parseFloat(req.body.opacity || '0.15')));
    const fontSize = Math.min(80, Math.max(12, parseInt(req.body.fontSize || '40', 10)));
    const position = req.body.position || 'center';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const pages = pdfDoc.getPages();

      console.log(`[Watermark PDF] Applying watermark "${watermarkText}" to ${pages.length} pages at position "${position}"`);

      pages.forEach((page) => {
        const { width, height } = page.getSize();
        const textWidth = watermarkText.length * fontSize * 0.55;
        const textHeight = fontSize;
        const margin = 30;

        let x = 0;
        let y = 0;
        let rotateAngle = 0;

        switch (position) {
          case 'top-left':
            x = margin;
            y = height - margin - textHeight;
            break;
          case 'top-center':
            x = (width - textWidth) / 2;
            y = height - margin - textHeight;
            break;
          case 'top-right':
            x = width - margin - textWidth;
            y = height - margin - textHeight;
            break;
          case 'bottom-left':
            x = margin;
            y = margin;
            break;
          case 'bottom-center':
            x = (width - textWidth) / 2;
            y = margin;
            break;
          case 'bottom-right':
            x = width - margin - textWidth;
            y = margin;
            break;
          case 'center':
          default:
            x = (width - textWidth) / 2;
            y = (height - textHeight) / 2;
            rotateAngle = 45;
            break;
        }

        let safeWatermark = watermarkText;
        try {
          font.encodeText(safeWatermark);
        } catch {
          safeWatermark = sanitizeWinAnsi(safeWatermark);
        }

        page.drawText(safeWatermark, {
          x,
          y,
          size: fontSize,
          font,
          color: rgb(0.5, 0.5, 0.5),
          opacity,
          rotate: degrees(rotateAngle),
        });
      });

      const bytes = await pdfDoc.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Watermark "${watermarkText}" applied to all ${pages.length} page(s) successfully.`,
        fileData: base64,
        fileName: `watermarked_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Watermark PDF] Error:', error);
      res.status(500).json({
        error: 'Processing Failed',
        message: error.message || 'Failed to watermark PDF.',
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/remove-pages
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/remove-pages',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    // pageNumbers: comma-separated 1-indexed pages to remove, e.g. "1,3,5"
    const pageNumbersRaw: string = req.body.pageNumbers || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }
    if (!pageNumbersRaw.trim()) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'pageNumbers is required. Provide comma-separated 1-indexed page numbers to remove.',
      });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const totalPages = pdfDoc.getPageCount();

      const pagesToRemove = new Set<number>();
      for (const token of pageNumbersRaw.split(',')) {
        const part = token.trim();
        if (!part) continue;
        if (part.includes('-')) {
          const [startStr, endStr] = part.split('-');
          const start = parseInt(startStr.trim(), 10);
          const end = parseInt(endStr.trim(), 10);
          if (!isNaN(start) && !isNaN(end)) {
            const lo = Math.max(1, Math.min(start, end));
            const hi = Math.min(totalPages, Math.max(start, end));
            for (let p = lo; p <= hi; p++) {
              pagesToRemove.add(p - 1);
            }
          }
        } else {
          const pageNum = parseInt(part, 10);
          if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
            pagesToRemove.add(pageNum - 1);
          }
        }
      }

      if (pagesToRemove.size === 0) {
        res.status(400).json({
          error: 'Bad Request',
          message: `No valid page numbers provided. Document has ${totalPages} page(s).`,
        });
        return;
      }

      if (pagesToRemove.size >= totalPages) {
        res.status(400).json({
          error: 'Bad Request',
          message: 'Cannot remove all pages. At least one page must remain.',
        });
        return;
      }

      console.log(`[Remove Pages] Removing pages ${[...pagesToRemove].map(i => i+1).join(',')} from ${totalPages}-page PDF`);

      const keepIndices = Array.from({ length: totalPages }, (_, i) => i).filter(
        (i) => !pagesToRemove.has(i)
      );

      const resultPdf = await PDFDocument.create();
      const copied = await resultPdf.copyPages(pdfDoc, keepIndices);
      copied.forEach((p) => resultPdf.addPage(p));

      const bytes = await resultPdf.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Removed ${pagesToRemove.size} page(s). Document now has ${keepIndices.length} page(s).`,
        fileData: base64,
        fileName: `pages_removed_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Remove Pages] Error:', error);
      res.status(500).json({ error: 'Processing Failed', message: error.message || 'Failed to remove pages.' });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/extract-pages
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/extract-pages',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    // pageRanges: e.g. "1-3,5,7-9" (1-indexed)
    const pageRangesRaw: string = req.body.pageRanges || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }
    if (!pageRangesRaw.trim()) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'pageRanges is required. E.g. "1-3,5,7-9"',
      });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const totalPages = pdfDoc.getPageCount();

      const extractIndices: number[] = [];
      for (const part of pageRangesRaw.split(',')) {
        const trimmed = part.trim();
        if (trimmed.includes('-')) {
          const [startStr, endStr] = trimmed.split('-');
          const start = Math.max(1, parseInt(startStr, 10));
          const end = Math.min(totalPages, parseInt(endStr, 10));
          for (let i = start; i <= end; i++) extractIndices.push(i - 1);
        } else {
          const pg = parseInt(trimmed, 10);
          if (pg >= 1 && pg <= totalPages) extractIndices.push(pg - 1);
        }
      }

      const uniqueIndices = [...new Set(extractIndices)].sort((a, b) => a - b);

      if (uniqueIndices.length === 0) {
        res.status(400).json({
          error: 'Bad Request',
          message: `No valid pages found. Document has ${totalPages} page(s).`,
        });
        return;
      }

      console.log(`[Extract Pages] Extracting ${uniqueIndices.length} pages from ${totalPages}-page PDF`);

      const resultPdf = await PDFDocument.create();
      const copied = await resultPdf.copyPages(pdfDoc, uniqueIndices);
      copied.forEach((p) => resultPdf.addPage(p));

      const bytes = await resultPdf.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Extracted ${uniqueIndices.length} page(s) from a ${totalPages}-page document.`,
        fileData: base64,
        fileName: `extracted_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Extract Pages] Error:', error);
      res.status(500).json({ error: 'Processing Failed', message: error.message || 'Failed to extract pages.' });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/page-numbers
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/page-numbers',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const position: string = req.body.position || 'bottom-center'; // top-left, top-center, top-right, bottom-left, bottom-center, bottom-right
    const startNumber = parseInt(req.body.startNumber || '1', 10);
    const fontSize = Math.min(18, Math.max(6, parseInt(req.body.fontSize || '10', 10)));
    const prefix: string = req.body.prefix || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const pages = pdfDoc.getPages();
      const margin = 20;

      console.log(`[Page Numbers] Adding page numbers to ${pages.length} pages, position=${position}`);

      pages.forEach((page, idx) => {
        const { width, height } = page.getSize();
        const pageLabel = `${prefix}${startNumber + idx}`;
        const textWidth = pageLabel.length * fontSize * 0.55;

        let x: number;
        let y: number;

        const isBottom = position.startsWith('bottom');
        y = isBottom ? margin : height - margin - fontSize;

        if (position.endsWith('left')) {
          x = margin;
        } else if (position.endsWith('right')) {
          x = width - margin - textWidth;
        } else {
          x = (width - textWidth) / 2;
        }

        let safeLabel = pageLabel;
        try {
          font.encodeText(safeLabel);
        } catch {
          safeLabel = sanitizeWinAnsi(safeLabel);
        }

        page.drawText(safeLabel, {
          x,
          y,
          size: fontSize,
          font,
          color: rgb(0.3, 0.3, 0.3),
        });
      });

      const bytes = await pdfDoc.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Page numbers added to all ${pages.length} page(s) starting from ${startNumber}.`,
        fileData: base64,
        fileName: `numbered_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Page Numbers] Error:', error);
      res.status(500).json({ error: 'Processing Failed', message: error.message || 'Failed to add page numbers.' });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/repair
// Attempts to reload and re-save the PDF to fix minor structural corruption.
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/repair',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    try {
      console.log(`[Repair PDF] Attempting repair on ${file.size}-byte file`);
      // Load with ignoreEncryption and then re-save — fixes most cross-reference table issues
      const pdfDoc = await PDFDocument.load(file.buffer, {
        ignoreEncryption: true,
        updateMetadata: false,
      });

      const bytes = await pdfDoc.save({ useObjectStreams: false });
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'PDF repaired and re-serialised successfully. Cross-reference tables and object streams have been rebuilt.',
        fileData: base64,
        fileName: `repaired_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Repair PDF] Error:', error);
      res.status(500).json({
        error: 'Repair Failed',
        message: `Could not repair PDF: ${error.message}. The file may be too severely corrupted.`,
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/unlock
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/unlock',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const password = req.body.password || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      console.log(`[Unlock PDF] Attempting to unlock ${file.size}-byte file`);
      await fs.promises.writeFile(inputTempPath, file.buffer);

      const scriptPath = path.join(__dirname, '../scripts/unlock.py');
      await runPythonScript( [
        scriptPath,
        inputTempPath,
        outputTempPath,
        password,
      ]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Python unlock script did not generate output file.');
      }

      const unlockedBytes = await fs.promises.readFile(outputTempPath);
      const base64 = unlockedBytes.toString('base64');

      res.status(200).json({
        success: true,
        message: 'PDF unlocked and decrypted successfully.',
        fileData: base64,
        fileName: `unlocked_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Unlock PDF] Error:', error);
      if (error.stderr && error.stderr.includes('AUTH_FAILED')) {
        res.status(401).json({
          error: 'Authentication Failed',
          message: 'Incorrect password. Please enter the correct password to unlock this PDF.',
        });
      } else if (error.stderr && error.stderr.includes('NOT_ENCRYPTED')) {
        res.status(400).json({
          error: 'Not Encrypted',
          message: 'This PDF is not password-protected. It does not need to be unlocked.',
        });
      } else {
        res.status(500).json({
          error: 'Unlock Failed',
          message: error.message || 'Failed to decrypt/unlock PDF.',
        });
      }
    } finally {
      try {
        if (fs.existsSync(inputTempPath)) {
          fs.unlinkSync(inputTempPath);
        }
        if (fs.existsSync(outputTempPath)) {
          fs.unlinkSync(outputTempPath);
        }
      } catch (cleanupErr) {
        console.error('[Unlock PDF] Temp file cleanup error:', cleanupErr);
      }
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/jpg-to-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/jpg-to-pdf',
  upload.array('files'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const files = req.files as Express.Multer.File[];

    if (!files || files.length === 0) {
      res.status(400).json({ error: 'Bad Request', message: 'At least one image file is required.' });
      return;
    }

    try {
      console.log(`[JPG to PDF] Converting ${files.length} image(s) to PDF`);
      const pdfDoc = await PDFDocument.create();

      const embeddedImages = await mapInBatches(files, 3, async (file) => {
        let mime = file.mimetype;

        // Extension fallback if mime type is generic octet-stream
        if (mime === 'application/octet-stream') {
          const ext = path.extname(file.originalname || '').toLowerCase();
          if (ext === '.jpg' || ext === '.jpeg') {
            mime = 'image/jpeg';
          } else if (ext === '.png') {
            mime = 'image/png';
          }
        }

        if (mime === 'image/jpeg' || mime === 'image/jpg') {
          return pdfDoc.embedJpg(file.buffer);
        }
        if (mime === 'image/png') {
          return pdfDoc.embedPng(file.buffer);
        }
        console.warn(`[JPG to PDF] Skipping unsupported mime type: ${mime}`);
        return null;
      });

      for (const image of embeddedImages) {
        if (!image) continue;
        const page = pdfDoc.addPage([image.width, image.height]);
        page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
      }

      if (pdfDoc.getPageCount() === 0) {
        res.status(400).json({ error: 'Bad Request', message: 'No valid JPG or PNG images found in the upload.' });
        return;
      }

      const bytes = await pdfDoc.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `${pdfDoc.getPageCount()} image(s) converted to PDF successfully.`,
        fileData: base64,
        fileName: `converted_images_${Date.now()}.pdf`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[JPG to PDF] Error:', error);
      res.status(500).json({
        error: 'Processing Failed',
        message: error.message || 'Failed to convert image(s) to PDF.',
      });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/pdf-to-jpg  (extracts text as a "page-list" alternative)
// Note: Real rasterisation needs canvas/puppeteer. We return page metadata instead.
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/pdf-to-jpg',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.zip`);

    try {
      console.log(`[PDF to JPG] Converting ${file.size}-byte PDF to JPEG Zip`);
      await fs.promises.writeFile(inputTempPath, file.buffer);

      const scriptPath = path.join(__dirname, '../scripts/pdf_to_jpg.py');
      await runPythonScript( [
        scriptPath,
        inputTempPath,
        outputTempPath,
      ]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Python pdf-to-jpg script did not generate output file.');
      }

      const zipBytes = await fs.promises.readFile(outputTempPath);
      const base64 = zipBytes.toString('base64');

      res.status(200).json({
        success: true,
        message: 'PDF pages converted to JPEG images and packaged in a ZIP file successfully.',
        fileData: base64,
        fileName: `${path.parse(file.originalname || 'document').name}_images.zip`,
        downloadUrl: `data:application/zip;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[PDF to JPG] Error:', error);
      res.status(500).json({
        error: 'Processing Failed',
        message: error.message || 'Failed to convert PDF to JPEGs.',
      });
    } finally {
      try {
        if (fs.existsSync(inputTempPath)) {
          fs.unlinkSync(inputTempPath);
        }
        if (fs.existsSync(outputTempPath)) {
          fs.unlinkSync(outputTempPath);
        }
      } catch (cleanupErr) {
        console.error('[PDF to JPG] Temp file cleanup error:', cleanupErr);
      }
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/ai-summarizer
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/ai-summarizer',
  aiLimiter,
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const groqKey = (req.headers['x-openrouter-key'] as string) || (req.headers['x-gemini-key'] as string) || req.body.apiKey;
    const summaryFormat: string = req.body.summaryFormat || 'bullets';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF document is required.' });
      return;
    }
    if (!groqKey) {
      res.status(400).json({
        error: 'API Key Missing',
        message: 'A Groq API key must be provided to use the AI Summarizer.',
      });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const inputTempPath = path.join(tempDir, `sum-${Date.now()}-${Math.round(Math.random() * 1e6)}.pdf`);

    try {
      console.log(`[AI Summarizer] File: ${file.size} bytes, format: ${summaryFormat}, model: ${DEFAULT_GROQ_MODEL}`);

      await fs.promises.writeFile(inputTempPath, file.buffer);
      const extractScript = path.join(__dirname, '../scripts/extract_pdf_for_ai.py');
      const { stdout } = await runPythonScript([extractScript, inputTempPath, 'text']);
      const extracted = JSON.parse(stdout || '{}');
      const pdfText: string = (extracted.text || '').trim();

      if (!pdfText) {
        throw new Error('Could not extract readable text from this PDF.');
      }

      const prompt =
        summaryFormat === 'paragraph'
          ? 'Analyze this PDF document text and generate a clear, concise executive summary in fluid paragraph form, highlighting key points and conclusions. Use plain text only—never use Markdown symbols like *, **, ***, #, ##, or backticks.'
          : 'Analyze this PDF document text and generate a structured executive summary with clean bullet points for key findings, main topics, and actionable insights. Use plain text only—never use Markdown symbols like *, **, ***, #, ##, or backticks.';

      const summaryText = await callGroq(groqKey, [
        { role: 'user', content: `${prompt}\n\n${pdfText.slice(0, 18000)}` },
      ]);
      const summaryPdfBase64 = await createPdfFromText(summaryText, 'AI EXECUTIVE SUMMARY — OmniPDF');

      res.status(200).json({
        success: true,
        summary: summaryText,
        fileData: summaryPdfBase64,
        fileName: `summary_${file.originalname || 'document'}.pdf`,
        downloadUrl: `data:application/pdf;base64,${summaryPdfBase64}`,
      });
    } catch (error: any) {
      console.error('[AI Summarizer] Error:', error);
      res.status(500).json({
        error: 'AI Processing Failed',
        message: error.message || 'Could not summarize document. Check your Groq API key.',
      });
    } finally {
      try { if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath); } catch {}
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/organize-pdf (reorder pages)
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/organize-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    // pageOrder: comma-separated 1-indexed new order, e.g. "3,1,2" for 3-page PDF
    const pageOrderRaw: string = req.body.pageOrder || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    try {
      const pdfDoc = await loadPdf(file.buffer);
      const totalPages = pdfDoc.getPageCount();

      let newOrder: number[];
      const trimmedOrder = pageOrderRaw.trim().toLowerCase();
      if (!trimmedOrder || trimmedOrder === 'reverse') {
        // Default: reverse pages
        newOrder = Array.from({ length: totalPages }, (_, i) => totalPages - 1 - i);
      } else if (trimmedOrder === 'normal') {
        // Keep original order
        newOrder = Array.from({ length: totalPages }, (_, i) => i);
      } else {
        newOrder = pageOrderRaw
          .split(',')
          .map((s) => parseInt(s.trim(), 10) - 1)
          .filter((i) => i >= 0 && i < totalPages);

        if (newOrder.length === 0) {
          res.status(400).json({ error: 'Bad Request', message: 'Invalid pageOrder provided.' });
          return;
        }
      }

      console.log(`[Organize PDF] Reordering ${totalPages} pages`);
      const resultPdf = await PDFDocument.create();
      const copied = await resultPdf.copyPages(pdfDoc, newOrder);
      copied.forEach((p) => resultPdf.addPage(p));

      const bytes = await resultPdf.save();
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Pages reorganised successfully (${newOrder.length} pages in new order).`,
        fileData: base64,
        fileName: `organized_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Organize PDF] Error:', error);
      res.status(500).json({ error: 'Processing Failed', message: error.message || 'Failed to organize PDF.' });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/log
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/log',
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const { toolName, status } = req.body;
    console.log(`[OmniPDF Log] Tool Usage: ${toolName} - Status: ${status}`);
    res.status(200).json({ success: true, logId: `log_${Date.now()}` });
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/ocr
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/ocr',
  aiLimiter,
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const groqKey = (req.headers['x-openrouter-key'] as string) || (req.headers['x-gemini-key'] as string) || req.body.apiKey;

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF document is required.' });
      return;
    }
    if (!groqKey) {
      res.status(400).json({
        error: 'API Key Missing',
        message: 'A Groq API key must be provided to use the OCR PDF tool.',
      });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const inputTempPath = path.join(tempDir, `ocr-${Date.now()}-${Math.round(Math.random() * 1e6)}.pdf`);

    try {
      console.log(`[OCR PDF] File: ${file.size} bytes, model: ${DEFAULT_GROQ_MODEL}`);

      await fs.promises.writeFile(inputTempPath, file.buffer);
      const extractScript = path.join(__dirname, '../scripts/extract_pdf_for_ai.py');
      const { stdout } = await runPythonScript([extractScript, inputTempPath, 'text']);
      const extracted = JSON.parse(stdout || '{}');
      const pdfText: string = (extracted.text || '').trim();

      if (!pdfText) {
        throw new Error('This PDF contains image-only pages without selectable text (Groq text models require selectable text).');
      }

      const ocrText = await callGroq(groqKey, [
        {
          role: 'user',
          content:
            "Clean, format, and restore structure (headings, paragraphs, lists) for the following extracted PDF text. Use plain text only—never use Markdown symbols like *, **, ***, #, ##, or backticks. Return only the clean formatted text without extra commentary.\n\n" +
            pdfText.slice(0, 18000),
        },
      ]);
      const ocrPdfBase64 = await createPdfFromText(ocrText, 'OCR EXTRACTED DOCUMENT — OmniPDF');

      res.status(200).json({
        success: true,
        summary: ocrText,
        fileData: ocrPdfBase64,
        fileName: `ocr_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${ocrPdfBase64}`,
      });
    } catch (error: any) {
      console.error('[OCR PDF] Error:', error);
      res.status(500).json({
        error: 'OCR Processing Failed',
        message: error.message || 'Could not process document. Check if your Groq API key is valid.',
      });
    } finally {
      try { if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath); } catch {}
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/word-to-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/word-to-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A Word file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.docx`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/word_to_pdf.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Word to PDF script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'Word document converted to PDF successfully.',
        fileData: base64,
        fileName: `converted_${file.originalname.replace(/\.[^/.]+$/, '')}.pdf`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Word to PDF] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert Word to PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/powerpoint-to-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/powerpoint-to-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PowerPoint file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputExt = path.extname(file.originalname) || '.pptx';
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}${inputExt}`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/powerpoint_to_pdf.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('PowerPoint to PDF script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'PowerPoint presentation converted to PDF successfully.',
        fileData: base64,
        fileName: `converted_${file.originalname.replace(/\.[^/.]+$/, '')}.pdf`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[PowerPoint to PDF] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert PowerPoint to PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/excel-to-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/excel-to-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'An Excel file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputExt = path.extname(file.originalname) || '.xlsx';
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}${inputExt}`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/excel_to_pdf.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Excel to PDF script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'Excel spreadsheet converted to PDF successfully.',
        fileData: base64,
        fileName: `converted_${file.originalname.replace(/\.[^/.]+$/, '')}.pdf`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Excel to PDF] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert Excel to PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/html-to-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/html-to-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const rawUrl = typeof req.body.url === 'string' ? req.body.url.trim() : '';

    if (!file && !rawUrl) {
      res.status(400).json({ error: 'Bad Request', message: 'An HTML file or a website URL is required.' });
      return;
    }
    if (rawUrl && !/^https?:\/\/.+/i.test(rawUrl)) {
      res.status(400).json({ error: 'Bad Request', message: 'URL must start with http:// or https://' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.html`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      const scriptPath = path.join(__dirname, '../scripts/html_to_pdf.py');
      if (rawUrl) {
        await runPythonScript([scriptPath, rawUrl, outputTempPath, '--url']);
      } else if (file) {
        await fs.promises.writeFile(inputTempPath, file.buffer);
        await runPythonScript([scriptPath, inputTempPath, outputTempPath]);
      }

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('HTML to PDF script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');
      const outName = rawUrl
        ? `webpage_${rawUrl.replace(/^https?:\/\//i, '').replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, 40)}.pdf`
        : `converted_${(file?.originalname || 'page').replace(/\.[^/.]+$/, '')}.pdf`;

      res.status(200).json({
        success: true,
        message: 'HTML/URL converted to PDF successfully.',
        fileData: base64,
        fileName: outName,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[HTML to PDF] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert HTML/URL to PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/pdf-to-word
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/pdf-to-word',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const geminiApiKey = (req.headers['x-gemini-key'] as string) || req.body.geminiKey || req.body.apiKey || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.docx`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/pdf_to_word.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath, geminiApiKey, DEFAULT_GROQ_MODEL]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('PDF to Word script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: geminiApiKey
          ? 'PDF converted to editable Word document using Gemini AI.'
          : 'PDF converted to Word document successfully.',
        fileData: base64,
        fileName: `converted_${file.originalname.replace(/\.[^/.]+$/, '')}.docx`,
        downloadUrl: `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[PDF to Word] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert PDF to Word.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/pdf-to-powerpoint
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/pdf-to-powerpoint',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const geminiApiKey = (req.headers['x-gemini-key'] as string) || req.body.geminiKey || req.body.apiKey || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pptx`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/pdf_to_powerpoint.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath, geminiApiKey, DEFAULT_GROQ_MODEL]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('PDF to PowerPoint script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: geminiApiKey
          ? 'PDF converted to slide presentation outline using Gemini AI.'
          : 'PDF converted to PowerPoint slides successfully.',
        fileData: base64,
        fileName: `converted_${file.originalname.replace(/\.[^/.]+$/, '')}.pptx`,
        downloadUrl: `data:application/vnd.openxmlformats-officedocument.presentationml.presentation;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[PDF to PowerPoint] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert PDF to PowerPoint.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/pdf-to-excel
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/pdf-to-excel',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const geminiApiKey = (req.headers['x-gemini-key'] as string) || req.body.geminiKey || req.body.apiKey || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.xlsx`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/pdf_to_excel.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath, geminiApiKey, DEFAULT_GROQ_MODEL]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('PDF to Excel script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: geminiApiKey
          ? 'PDF tables extracted into Excel spreadsheet using Gemini AI.'
          : 'PDF tables converted to Excel workbook successfully.',
        fileData: base64,
        fileName: `converted_${file.originalname.replace(/\.[^/.]+$/, '')}.xlsx`,
        downloadUrl: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[PDF to Excel] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert PDF to Excel.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/pdf-to-pdfa
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/pdf-to-pdfa',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/pdf_to_pdfa.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('PDF to PDF/A script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'PDF converted to PDF/A compliant document successfully.',
        fileData: base64,
        fileName: `pdfa_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[PDF to PDF/A] Error:', error);
      res.status(500).json({
        error: 'Conversion Failed',
        message: error.message || 'Could not convert PDF to PDF/A.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/crop
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/crop',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const left = req.body.left || '10';
    const top = req.body.top || '10';
    const right = req.body.right || '10';
    const bottom = req.body.bottom || '10';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/crop.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath, left, top, right, bottom]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Crop script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `PDF margins cropped successfully (Left: ${left}%, Top: ${top}%, Right: ${right}%, Bottom: ${bottom}%).`,
        fileData: base64,
        fileName: `cropped_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Crop PDF] Error:', error);
      res.status(500).json({
        error: 'Cropping Failed',
        message: error.message || 'Could not crop PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/pdf-forms
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/pdf-forms',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/pdf_forms.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('PDF Forms flattening script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'Interactive form fields flattened successfully.',
        fileData: base64,
        fileName: `flattened_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Flatten Forms] Error:', error);
      res.status(500).json({
        error: 'Flatten Failed',
        message: error.message || 'Could not flatten PDF forms.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/sign
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/sign',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const signatureText = req.body.signatureText || 'OmniPDF User';
    const signatureImage = req.body.signatureImage || '';
    const signaturePosition = req.body.signaturePosition || 'bottom-right';
    const signaturePages = req.body.signaturePages || 'last';
    const includeDate = req.body.includeDate !== undefined ? String(req.body.includeDate) : 'true';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);
    const sigImgTempPath = path.join(tempDir, `sig-${uniqueSuffix}.png`);
    let hasSigImg = false;

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      if (typeof signatureImage === 'string' && signatureImage.startsWith('data:image/')) {
        const base64Part = signatureImage.split(',')[1];
        if (base64Part) {
          await fs.promises.writeFile(sigImgTempPath, Buffer.from(base64Part, 'base64'));
          hasSigImg = true;
        }
      }

      const scriptPath = path.join(__dirname, '../scripts/sign.py');
      await runPythonScript([
        scriptPath,
        inputTempPath,
        outputTempPath,
        signatureText,
        hasSigImg ? sigImgTempPath : '',
        signaturePosition,
        signaturePages,
        includeDate,
      ]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Sign script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `PDF signed successfully as: '${signatureText}'.`,
        fileData: base64,
        fileName: `signed_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Sign PDF] Error:', error);
      res.status(500).json({
        error: 'Sign Failed',
        message: error.message || 'Could not sign PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
      if (fs.existsSync(sigImgTempPath)) fs.unlinkSync(sigImgTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/redact
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/redact',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const term = req.body.term || req.body.termToRedact || '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    if (!term) {
      res.status(400).json({ error: 'Bad Request', message: 'A term to redact is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/redact.py');

      await runPythonScript( [scriptPath, inputTempPath, outputTempPath, term]);

      if (!fs.existsSync(outputTempPath)) {
        throw new Error('Redact script did not generate output file.');
      }

      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: `Permanently redacted all instances of '${term}' from the PDF.`,
        fileData: base64,
        fileName: `redacted_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Redact PDF] Error:', error);
      res.status(500).json({
        error: 'Redaction Failed',
        message: error.message || 'Could not redact PDF.',
      });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/compare
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/compare',
  upload.any(),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    let file1: Express.Multer.File | undefined;
    let file2: Express.Multer.File | undefined;

    if (Array.isArray(req.files)) {
      const filesArray = req.files as Express.Multer.File[];
      file1 = filesArray.find((f) => f.fieldname === 'file1') || filesArray[0];
      file2 = filesArray.find((f) => f.fieldname === 'file2') || filesArray[1];
    }

    if (!file1 || !file2) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'Two PDF files (file1 and file2) are required for comparison.',
      });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const path1 = path.join(tempDir, `input1-${uniqueSuffix}.pdf`);
    const path2 = path.join(tempDir, `input2-${uniqueSuffix}.pdf`);
    const reportPath = path.join(tempDir, `report-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(path1, file1.buffer);
      await fs.promises.writeFile(path2, file2.buffer);
      const scriptPath = path.join(__dirname, '../scripts/compare.py');

      await runPythonScript( [scriptPath, path1, path2, reportPath]);

      if (!fs.existsSync(reportPath)) {
        throw new Error('Comparison script did not generate report file.');
      }

      const bytes = await fs.promises.readFile(reportPath);
      const base64 = Buffer.from(bytes).toString('base64');

      res.status(200).json({
        success: true,
        message: 'PDF comparison report generated successfully.',
        fileData: base64,
        fileName: 'comparison_report.pdf',
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Compare PDFs] Error:', error);
      res.status(500).json({
        error: 'Compare Failed',
        message: error.message || 'Could not compare PDFs.',
      });
    } finally {
      if (fs.existsSync(path1)) fs.unlinkSync(path1);
      if (fs.existsSync(path2)) fs.unlinkSync(path2);
      if (fs.existsSync(reportPath)) fs.unlinkSync(reportPath);
    }
  }
);

// POST /api/tools/header-footer
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/header-footer',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const headerText = typeof req.body.headerText === 'string' ? req.body.headerText : '';
    const footerText = typeof req.body.footerText === 'string' ? req.body.footerText : '';
    const fontSize = String(req.body.fontSize || '10');

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/header_footer.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath, headerText, footerText, fontSize]);
      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');
      res.status(200).json({
        success: true,
        message: 'Header & Footer added successfully.',
        fileData: base64,
        fileName: `header_footer_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Header & Footer] Error:', error);
      res.status(500).json({ error: 'Header/Footer Failed', message: error.message || 'Could not add header/footer.' });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/grayscale-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/grayscale-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/grayscale_pdf.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath]);
      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');
      res.status(200).json({
        success: true,
        message: 'PDF converted to Grayscale successfully.',
        fileData: base64,
        fileName: `grayscale_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Grayscale PDF] Error:', error);
      res.status(500).json({ error: 'Grayscale Failed', message: error.message || 'Could not convert PDF to grayscale.' });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/resize-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/resize-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const targetSize = typeof req.body.targetSize === 'string' ? req.body.targetSize : 'a4-portrait';
    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/resize_pdf.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath, targetSize]);
      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');
      res.status(200).json({
        success: true,
        message: 'PDF resized successfully.',
        fileData: base64,
        fileName: `resized_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Resize PDF] Error:', error);
      res.status(500).json({ error: 'Resize Failed', message: error.message || 'Could not resize PDF.' });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/translate-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/translate-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const apiKey = (req.headers['x-gemini-key'] as string) || (req.body.geminiKey as string) || '';
    const targetLang = typeof req.body.targetLang === 'string' ? req.body.targetLang : 'Hindi';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }
    if (!apiKey.trim()) {
      res.status(400).json({ error: 'API Key Required', message: 'Please provide your Groq API key.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);
    const outputTempPath = path.join(tempDir, `output-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/translate_pdf.py');
      await runPythonScript([scriptPath, inputTempPath, outputTempPath, apiKey.trim(), targetLang]);
      const bytes = await fs.promises.readFile(outputTempPath);
      const base64 = Buffer.from(bytes).toString('base64');
      res.status(200).json({
        success: true,
        message: `PDF translated to ${targetLang} successfully.`,
        fileData: base64,
        fileName: `translated_${targetLang.toLowerCase()}_${file.originalname || 'document.pdf'}`,
        downloadUrl: `data:application/pdf;base64,${base64}`,
      });
    } catch (error: any) {
      console.error('[Translate PDF] Error:', error);
      res.status(500).json({ error: 'Translation Failed', message: error.message || 'Could not translate PDF.' });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
      if (fs.existsSync(outputTempPath)) fs.unlinkSync(outputTempPath);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/tools/chat-pdf
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  '/chat-pdf',
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const file = req.file;
    const apiKey = (req.headers['x-gemini-key'] as string) || (req.body.geminiKey as string) || '';
    const question = typeof req.body.question === 'string' ? req.body.question.trim() : '';

    if (!file) {
      res.status(400).json({ error: 'Bad Request', message: 'A PDF file is required.' });
      return;
    }
    if (!apiKey.trim()) {
      res.status(400).json({ error: 'API Key Required', message: 'Please provide your Groq API key.' });
      return;
    }
    if (!question) {
      res.status(400).json({ error: 'Bad Request', message: 'Please enter a question about the PDF.' });
      return;
    }

    const tempDir = path.join(__dirname, '../../temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const inputTempPath = path.join(tempDir, `input-${uniqueSuffix}.pdf`);

    try {
      await fs.promises.writeFile(inputTempPath, file.buffer);
      const scriptPath = path.join(__dirname, '../scripts/chat_pdf.py');
      const { stdout } = await runPythonScript([scriptPath, inputTempPath, apiKey.trim(), question]);
      res.status(200).json({
        success: true,
        message: 'Answer generated successfully.',
        summary: stdout.trim(),
      });
    } catch (error: any) {
      console.error('[Chat with PDF] Error:', error);
      res.status(500).json({ error: 'Chat Failed', message: error.message || 'Could not answer question.' });
    } finally {
      if (fs.existsSync(inputTempPath)) fs.unlinkSync(inputTempPath);
    }
  }
);

// Generic placeholder for tools that are truly coming soon or not implemented
const NOT_IMPLEMENTED_TOOLS: string[] = [];

NOT_IMPLEMENTED_TOOLS.forEach((toolId) => {
  router.post(`/${toolId}`, upload.any(), (req, res) => {
    res.status(501).json({
      error: 'Not Implemented',
      message: `The "${toolId}" tool requires a server-side binary or third-party API that is not currently installed.`,
      toolId,
      status: 'coming_soon',
    });
  });
});

export default router;

