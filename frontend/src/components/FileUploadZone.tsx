import React, { useState, useRef, DragEvent, useEffect } from 'react';
import {
  Camera24Filled,
  BookOpen20Regular,
  Eye20Regular,
  EyeOff20Regular,
  Camera20Regular,
  Delete20Regular,
  Settings20Regular,
  Flash20Filled,
  Warning20Regular,
  ArrowSync20Regular,
} from '@fluentui/react-icons';
import * as pdfjs from 'pdfjs-dist';

// Point the worker at the bundled worker file
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).href;

const getFileExtension = (file: File): string => {
  const dotIndex = file.name.lastIndexOf('.');
  return dotIndex !== -1 ? file.name.substring(dotIndex + 1).toLowerCase() : '';
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const getFileColor = (file: File): string => {
  const ext = getFileExtension(file);
  if (ext === 'pdf') return '#ef4444'; // Red
  if (ext === 'docx' || ext === 'doc') return '#2563eb'; // Blue
  if (ext === 'pptx' || ext === 'ppt') return '#ea580c'; // Orange
  if (ext === 'xlsx' || ext === 'xls') return '#16a34a'; // Green
  if (ext === 'html' || ext === 'htm') return '#ca8a04'; // Yellow
  return '#64748b'; // Slate
};

const TOOL_GUIDES: Record<string, string[]> = {
  'merge': [
    'Upload multiple PDF files by clicking the box or dragging them in.',
    'Rearrange files in your preferred order by clicking to select and preview.',
    'Click "Process & Download" to compile them into a single PDF.'
  ],
  'split': [
    'Upload a single PDF document.',
    'Choose a split mode: either split every page, or specify custom ranges (e.g. 1-3, 4-6).',
    'Click "Process & Download" to compile. Results will download as a ZIP file.'
  ],
  'remove-pages': [
    'Upload your PDF document.',
    'Enter comma-separated page numbers you wish to remove (e.g. 1, 3, 5).',
    'Click "Process & Download" to compile and download your clean PDF.'
  ],
  'extract-pages': [
    'Upload your PDF document.',
    'Enter comma-separated page ranges or page numbers to extract (e.g. 1-3, 5).',
    'Click "Process & Download" to generate a new PDF with only those pages.'
  ],
  'organize-pdf': [
    'Upload your PDF document.',
    'Specify a new order for the pages (e.g. 3, 1, 2) or choose "Reverse Pages".',
    'Click "Process & Download" to restructure and download the PDF.'
  ],
  'scan-to-pdf': [
    'Allow camera access and scan pages sequentially using your camera.',
    'Or upload existing scanned page images (JPG, PNG).',
    'Click "Process & Download" to compile your images into an aligned PDF.'
  ],
  'compress': [
    'Upload one or more PDF files.',
    'Adjust the slider to choose your target size (compression ratio).',
    'Click "Process & Download" to download the optimized files.'
  ],
  'repair': [
    'Upload a corrupted, damaged, or unreadable PDF file.',
    'Our system will automatically attempt to repair malformed headers or corrupt byte streams.',
    'Click "Process & Download" to recover and download the repaired PDF.'
  ],
  'ocr': [
    'Upload a scanned PDF containing images of text.',
    'Provide your Google Gemini API Key in the config box.',
    'Click "Process & Download" to transcribe images into selectable, searchable text.'
  ],
  'watermark': [
    'Upload a PDF document.',
    'Set your custom watermark text, adjust opacity, choose font size, and set position (e.g. Center, Bottom-Right).',
    'Click "Process & Download" to apply stamp and download.'
  ],
  'rotate': [
    'Upload your PDF file.',
    'Rotate specific pages or all pages by clicking on the rotation options.',
    'Click "Process & Download" to rotate and download your PDF.'
  ],
  'page-numbers': [
    'Upload your PDF file.',
    'Choose the position for pagination (e.g. Bottom-Right, Top-Center) and start index.',
    'Click "Process & Download" to add page numbers.'
  ],
  'crop': [
    'Upload your PDF file.',
    'Set custom trim margins (Left, Top, Right, Bottom margins in %).',
    'Click "Process & Download" to crop and download.'
  ],
  'pdf-forms': [
    'Upload your PDF document containing interactive form fields.',
    'The system will flatten all inputs so the document contents are permanently set and uneditable.',
    'Click "Process & Download" to flatten and download.'
  ],
  'sign': [
    'Upload your PDF document.',
    'Enter your name signature text to generate digital name stamps.',
    'Click "Process & Download" to sign and download.'
  ],
  'redact': [
    'Upload your PDF document.',
    'Enter the text or phrase you wish to permanently redact (e.g. passwords, confidential terms).',
    'Click "Process & Download" to blackout the occurrences permanently.'
  ],
  'protect': [
    'Upload your PDF document.',
    'Enter a secure password to encrypt and lock your PDF file.',
    'Click "Process & Download" to protect and download.'
  ],
  'unlock': [
    'Upload an encrypted/password-locked PDF document.',
    'Enter the document password to authenticate.',
    'Click "Process & Download" to strip security and download an unlocked copy.'
  ],
  'ai-summarizer': [
    'Upload your PDF document.',
    'Enter your Groq API Key and select your preferred summary format.',
    'Click "Process & Download" to generate AI highlights and summary text.'
  ],
  'translate-pdf': [
    'Upload your PDF document.',
    'Enter your Groq API Key and pick the target language (e.g. Hindi, Bengali, Spanish).',
    'Click "Process & Download" to generate your translated A4 PDF.'
  ],
  'chat-pdf': [
    'Upload your PDF document.',
    'Enter your Groq API Key and type any question about the document.',
    'Click "Process & Download" to get an instant AI answer.'
  ],
  'header-footer': [
    'Upload your PDF document.',
    'Enter your header and/or footer text (use {page} and {total} for numbering).',
    'Click "Process & Download" to apply them to every page.'
  ],
  'grayscale-pdf': [
    'Upload your color PDF document.',
    'Click "Process & Download" to convert all pages to crisp Black & White / Grayscale.'
  ],
  'resize-pdf': [
    'Upload your PDF document.',
    'Select your target uniform page size (A4 Portrait, A4 Landscape, or US Letter).',
    'Click "Process & Download" to resize all pages cleanly.'
  ],
  'jpg-to-pdf': [
    'Upload one or more JPG/PNG images.',
    'Our system will automatically compile and align them into a single multi-page PDF.',
    'Click "Process & Download" to convert.'
  ]
};

const DEFAULT_GUIDE = [
  'Upload your files into the workspace.',
  'Configure any options in the Options Configurator.',
  'Click "Process & Download" to run and retrieve your output.'
];

interface FileUploadZoneProps {
  toolName: string;
  toolId?: string;
  acceptedMimeTypes?: string[];
  allowMultiple?: boolean;
  isIntelligence?: boolean;
  onProcess: (files: File[], options: Record<string, any>) => Promise<void>;
}

export const FileUploadZone: React.FC<FileUploadZoneProps> = ({
  toolName,
  toolId = '',
  acceptedMimeTypes = ['application/pdf'],
  allowMultiple = false,
  isIntelligence = false,
  onProcess,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fileRotations, setFileRotations] = useState<Record<string, number>>({});
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedPreviewIndex, setSelectedPreviewIndex] = useState<number>(0);
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [bigPreviewUrls, setBigPreviewUrls] = useState<Record<string, string>>({});
  const [pdfPagePreviews, setPdfPagePreviews] = useState<Record<string, string>>({});
  const [isFileLoading, setIsFileLoading] = useState(false);
  const [fileLoadingMessage, setFileLoadingMessage] = useState('');


  // ─── Tool-specific option states ─────────────────────────────────────────
  const [targetSize, setTargetSize] = useState<number>(500);
  const [targetUnit, setTargetUnit] = useState<'KB' | 'MB'>('KB');
  const [compressionPercent, setCompressionPercent] = useState<number>(50);
  const [compressMode, setCompressMode] = useState<'percent' | 'exact'>('percent');
  const [exactSizeInput, setExactSizeInput] = useState<string>('200');
  const [watermarkText, setWatermarkText] = useState('OmniPDF');
  const [watermarkFontSize, setWatermarkFontSize] = useState<number>(40);
  const [opacity, setOpacity] = useState<number>(0.15);
  const [watermarkPosition, setWatermarkPosition] = useState('');
  const [summaryFormat, setSummaryFormat] = useState<'bullets' | 'paragraph' | ''>('');
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem('groq_api_key') || '');
  const [geminiModel, setGeminiModel] = useState(() => localStorage.getItem('openrouter_model') || 'auto');
  const [showApiHelpModal, setShowApiHelpModal] = useState<boolean>(false);
  // Split
  const [splitMode, setSplitMode] = useState<'all' | 'half' | 'range' | ''>('');
  const [pageRanges, setPageRanges] = useState('');
  const [rangeFrom, setRangeFrom] = useState<string>('1');
  const [rangeTo, setRangeTo] = useState<string>('2');
  // Rotate
  const [rotateAngle, setRotateAngle] = useState<string>('');
  const [rotatePages, setRotatePages] = useState<string>('all');
  // Remove pages
  const [pageNumbers, setPageNumbers] = useState('');
  // Extract pages
  const [extractPageRanges, setExtractPageRanges] = useState('');
  // Organize
  const [pageOrder, setPageOrder] = useState('');
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [organizeMode, setOrganizeMode] = useState<'reverse' | 'normal' | 'custom' | ''>('');
  // Page numbers
  const [pageNumPosition, setPageNumPosition] = useState('');
  const [pageNumStart, setPageNumStart] = useState<number>(1);
  const [pageNumPrefix, setPageNumPrefix] = useState('');
  // Protect / Unlock
  const [pdfPassword, setPdfPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Crop
  const [cropLeft, setCropLeft] = useState<number>(10);
  const [cropTop, setCropTop] = useState<number>(10);
  const [cropRight, setCropRight] = useState<number>(10);
  const [cropBottom, setCropBottom] = useState<number>(10);
  // Sign
  const [signatureMode, setSignatureMode] = useState<'draw' | 'type'>('draw');
  const [signatureText, setSignatureText] = useState<string>('John Doe');
  const [signatureInk, setSignatureInk] = useState<string>('#0F172A');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string>('');
  const [hasDrawnSignature, setHasDrawnSignature] = useState<boolean>(false);
  const [signaturePosition, setSignaturePosition] = useState<'bottom-right' | 'bottom-left' | 'bottom-center'>('bottom-right');
  const [signaturePages, setSignaturePages] = useState<'last' | 'first' | 'all'>('last');
  const [includeSignDate, setIncludeSignDate] = useState<boolean>(true);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingSigRef = useRef<boolean>(false);
  // Redact
  const [redactTerm, setRedactTerm] = useState<string>('');
  // New tools (Header/Footer, Resize, Translate, Chat, URL-to-PDF)
  const [headerText, setHeaderText] = useState<string>('');
  const [footerText, setFooterText] = useState<string>('Page {page} of {total}');
  const [hfFontSize, setHfFontSize] = useState<number>(10);
  const [targetPageSize, setTargetPageSize] = useState<string>('a4-portrait');
  const [translateLang, setTranslateLang] = useState<string>('Hindi');
  const [chatQuestion, setChatQuestion] = useState<string>('');
  const [htmlUrl, setHtmlUrl] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Camera Scanner states and refs
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const startCamera = async () => {
    try {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facingMode }
      });
      setStream(newStream);
      setIsCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = newStream;
      }
    } catch (err) {
      console.error('Failed to start camera:', err);
      setErrorMessage('Could not access the camera. Please ensure camera permissions are granted.');
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    setIsCameraActive(false);
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const context = canvas.getContext('2d');
      if (context) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);

        canvas.toBlob((blob) => {
          if (blob) {
            const index = files.length + 1;
            const file = new File([blob], `scan_page_${index}.jpg`, { type: 'image/jpeg' });
            setFiles(prev => [...prev, file]);
          }
        }, 'image/jpeg', 0.95);
      }
    }
  };

  const toggleFacingMode = () => {
    setFacingMode(prev => prev === 'user' ? 'environment' : 'user');
  };

  useEffect(() => {
    if (isCameraActive) {
      startCamera();
    }
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [facingMode, isCameraActive]);

  useEffect(() => {
    if (files.length > 0 && toolId === 'compress') {
      const targetBytes = files[0].size * (compressionPercent / 100);
      setTargetSize(parseFloat((targetBytes / 1024).toFixed(1)));
      setTargetUnit('KB');
    }
  }, [files, compressionPercent, toolId]);

  useEffect(() => {
    const detectPages = async () => {
      const pdfFiles = files.filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
      if (pdfFiles.length > 0) {
        setIsFileLoading(true);
        setFileLoadingMessage('Reading document structure and counting pages...');
        try {
          let firstPdfPageCount: number | null = null;
          for (const file of pdfFiles) {
            try {
              const arrayBuffer = await file.arrayBuffer();
              const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
              const pdfDoc = await loadingTask.promise;

              if (file === pdfFiles[0]) {
                firstPdfPageCount = pdfDoc.numPages;
              }

              if (pdfDoc.numPages === 0) {
                throw new Error('NO_PAGES');
              }

              if (toolId === 'split' && pdfDoc.numPages === 1) {
                throw new Error('SPLIT_ONE_PAGE');
              }

              if (toolId === 'unlock') {
                throw new Error('NOT_ENCRYPTED');
              }

              // Render first page preview for PDF
              try {
                const page = await pdfDoc.getPage(1);
                const viewport = page.getViewport({ scale: 1.5 });
                const canvas = document.createElement('canvas');
                const context = canvas.getContext('2d');
                if (context) {
                  canvas.height = viewport.height;
                  canvas.width = viewport.width;
                  await page.render({
                    canvasContext: context,
                    viewport: viewport,
                    canvas: canvas
                  }).promise;
                  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                  setPdfPagePreviews(prev => ({ ...prev, [file.name]: dataUrl }));
                }
              } catch (previewError) {
                console.error('Failed to generate preview for', file.name, previewError);
              }
            } catch (error: any) {
              if (error.message === 'NOT_ENCRYPTED') {
                setErrorMessage(pdfFiles.length === 1
                  ? "This PDF is not password-protected. It does not need to be unlocked."
                  : `The file "${file.name}" is not password-protected. It does not need to be unlocked.`
                );
                setFiles([]);
                return;
              }
              if (error.message === 'SPLIT_ONE_PAGE') {
                setErrorMessage("This PDF has only 1 page. A single-page PDF document cannot be split.");
                setFiles([]);
                return;
              }
              if (error.message === 'NO_PAGES') {
                setErrorMessage(pdfFiles.length === 1
                  ? "This PDF document contains no pages."
                  : `The file "${file.name}" contains no pages.`
                );
                setFiles([]);
                return;
              }

              if (error.name === 'PasswordException' || error.message?.toLowerCase().includes('password')) {
                if (toolId !== 'unlock') {
                  setErrorMessage(pdfFiles.length === 1
                    ? "This PDF is password-protected. Please decrypt it using the 'Unlock PDF' tool first."
                    : `The file "${file.name}" is password-protected. Please decrypt it using the 'Unlock PDF' tool first.`
                  );
                  setFiles([]);
                  return;
                }
                // If it is unlock, password protection is expected and correct, so we continue checking other files
              } else if (error.name === 'InvalidPDFException' || error.message?.toLowerCase().includes('invalid pdf') || error.message?.toLowerCase().includes('pdf header')) {
                setErrorMessage(`The file "${file.name}" appears to be corrupted or invalid. Please check the file and try again.`);
                setFiles([]);
                return;
              } else {
                setErrorMessage(`Failed to read the file "${file.name}": ${error.message || 'Invalid format.'}`);
                setFiles([]);
                return;
              }
            }
          }
          setPageCount(firstPdfPageCount);
        } catch (globalError: any) {
          console.error('Error validating PDFs:', globalError);
          setPageCount(null);
          setErrorMessage(`An error occurred while reading the PDFs: ${globalError.message}`);
          setFiles([]);
        } finally {
          setIsFileLoading(false);
          setFileLoadingMessage('');
        }
      } else {
        setPageCount(null);
      }
    };
    detectPages();
  }, [files, toolId]);

  useEffect(() => {
    const newBigUrls = { ...bigPreviewUrls };
    let updated = false;

    for (const file of files) {
      if (!newBigUrls[file.name]) {
        newBigUrls[file.name] = URL.createObjectURL(file);
        updated = true;
      }
    }

    if (updated) {
      setBigPreviewUrls(newBigUrls);
    }
  }, [files]);

  const bigPreviewUrlsRef = useRef<Record<string, string>>({});
  useEffect(() => {
    bigPreviewUrlsRef.current = bigPreviewUrls;
  }, [bigPreviewUrls]);

  useEffect(() => {
    return () => {
      Object.values(bigPreviewUrlsRef.current).forEach(url => {
        try {
          URL.revokeObjectURL(url);
        } catch (e) { }
      });
    };
  }, []);

  useEffect(() => {
    if (selectedPreviewIndex >= files.length && files.length > 0) {
      setSelectedPreviewIndex(files.length - 1);
    }
  }, [files, selectedPreviewIndex]);

  const renderBigPreview = (file: File) => {
    if (!file) return null;
    const ext = getFileExtension(file);
    const cachedUrl = bigPreviewUrls[file.name];
    if (!cachedUrl) return null;

    if (ext === 'pdf') {
      const generatedPreview = pdfPagePreviews[file.name];
      if (generatedPreview) {
        return (
          <img
            src={generatedPreview}
            alt="PDF Page 1 Preview"
            className="large-image-preview"
          />
        );
      }
      return (
        <iframe
          src={`${cachedUrl}#toolbar=0`}
          title="PDF Preview"
          className="large-pdf-preview"
        />
      );
    } else if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
      return (
        <img
          src={cachedUrl}
          alt="Image Preview"
          className="large-image-preview"
        />
      );
    } else {
      const fileColor = getFileColor(file);
      return (
        <div className="large-placeholder-preview">
          <div className="large-file-badge" style={{ backgroundColor: fileColor }}>
            {ext.toUpperCase()}
          </div>
          <p className="large-file-name">{file.name}</p>
          <p className="large-file-meta">
            Size: {(file.size / 1024 / 1024).toFixed(2)} MB | Preview not supported for this file type.
          </p>
        </div>
      );
    }
  };

  const rotateFile = (fileName: string) => {
    setFileRotations(prev => {
      const current = prev[fileName] || 0;
      const next = (current + 90) % 360;
      if (toolId === 'rotate') {
        setRotateAngle(String(next));
      }
      return { ...prev, [fileName]: next };
    });
  };

  const moveFile = (index: number, direction: 'left' | 'right') => {
    const newIndex = direction === 'left' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= files.length) return;
    const updatedFiles = [...files];
    const temp = updatedFiles[index];
    updatedFiles[index] = updatedFiles[newIndex];
    updatedFiles[newIndex] = temp;
    setFiles(updatedFiles);
  };

  const renderGuide = () => {
    const steps = TOOL_GUIDES[toolId || ''] || DEFAULT_GUIDE;
    return (
      <div className="guide-panel">
        <h4 className="guide-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BookOpen20Regular style={{ color: 'var(--colorBrandForeground1)', flexShrink: 0 }} />
          <span>Quick Guide: How to use {toolName}</span>
        </h4>
        <ol className="guide-steps">
          {steps.map((step, idx) => (
            <li key={idx} className="guide-step-item">
              <span className="guide-step-number">{idx + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  };

  const handleDrag = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  };

  const validateAndAddFiles = async (incoming: File[]) => {
    setIsFileLoading(true);
    setFileLoadingMessage('Importing files into workspace...');
    setErrorMessage(null);

    // Let the UI render the loading spinner first
    await new Promise(resolve => setTimeout(resolve, 80));

    try {
      const valid = incoming.filter(f => {
        const ext = getFileExtension(f);

        // Match by extension or MIME type for image tools
        if (toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf') {
          return ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(f.type) ||
            ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
        }

        // Define standard MIME-to-extension mappings for validation fallback
        const acceptedExtensions: Record<string, string[]> = {
          'application/pdf': ['pdf'],
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx', 'doc'],
          'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx', 'ppt'],
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx', 'xls', 'xlsm', 'csv', 'ods'],
          'text/html': ['html', 'htm']
        };

        // Standard MIME type check
        if (acceptedMimeTypes.includes(f.type)) {
          return true;
        }

        // Extension fallback check if MIME type is empty or unrecognized
        return acceptedMimeTypes.some(mime => {
          const exts = acceptedExtensions[mime] || [];
          return exts.includes(ext);
        });
      });

      if (valid.length === 0) {
        setErrorMessage(
          toolId === 'jpg-to-pdf'
            ? 'Please upload JPG or PNG image files.'
            : toolId === 'word-to-pdf'
              ? 'Please upload a valid Word document (.docx).'
              : toolId === 'powerpoint-to-pdf'
                ? 'Please upload a valid PowerPoint presentation (.pptx).'
                : toolId === 'excel-to-pdf'
                  ? 'Please upload a valid Excel or spreadsheet file (.xlsx, .xls, .csv, .ods).'
                  : toolId === 'html-to-pdf'
                    ? 'Please upload a valid HTML file (.html).'
                    : 'Invalid file type. Please upload a valid PDF document.'
        );
        return;
      }

      const maxCombinedLimit = 15 * 1024 * 1024; // 15MB total limit

      if (!allowMultiple) {
        const singleFile = valid[0];
        if (singleFile.size > maxCombinedLimit) {
          setErrorMessage(`"${singleFile.name}" is too large. Maximum allowed size is 15MB.`);
          return;
        }
        setFiles([singleFile]);
        setErrorMessage(null);
      } else {
        const addedFiles: File[] = [];
        const skippedFiles: string[] = [];
        let currentTotalSize = files.reduce((sum, f) => sum + f.size, 0);

        for (const file of valid) {
          if (currentTotalSize + file.size <= maxCombinedLimit) {
            addedFiles.push(file);
            currentTotalSize += file.size;
          } else {
            skippedFiles.push(file.name);
          }
        }

        if (addedFiles.length === 0 && skippedFiles.length > 0) {
          setErrorMessage(`Files could not be added. Adding them would exceed the 15MB combined limit.`);
          return;
        }

        const currentCount = files.length;
        const incomingCount = addedFiles.length;
        const totalCount = currentCount + incomingCount;
        const limit = toolId === 'compress' ? 10 : 100;
        if (totalCount > limit) {
          setErrorMessage(`Maximum upload limit is ${limit} files for this tool.`);
          return;
        }

        setFiles(prev => [...prev, ...addedFiles]);

        if (skippedFiles.length > 0) {
          setErrorMessage(`Some files were skipped to stay within the 15MB combined limit: ${skippedFiles.join(', ')}`);
        } else {
          setErrorMessage(null);
        }
      }
    } finally {
      setIsFileLoading(false);
      setFileLoadingMessage('');
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      validateAndAddFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      validateAndAddFiles(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => {
      const removed = prev[index];
      const updated = prev.filter((_, i) => i !== index);
      // Revoke the blob URL for the removed file to prevent memory leaks
      if (removed) {
        setBigPreviewUrls(urls => {
          const next = { ...urls };
          if (next[removed.name]) {
            URL.revokeObjectURL(next[removed.name]);
            delete next[removed.name];
          }
          return next;
        });
      }
      if (updated.length === 0 && fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return updated;
    });
  };

  const clearFiles = () => {
    setFiles([]);
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    if (!errorMessage && !showPreview && !showApiHelpModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setErrorMessage(null);
        setShowPreview(false);
        setShowApiHelpModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [errorMessage, showPreview, showApiHelpModal]);

  const handleTriggerProcess = async () => {
    if (files.length === 0 && !(toolId === 'html-to-pdf' && htmlUrl.trim())) {
      setErrorMessage('Please select at least one file to process.');
      return;
    }

    if (toolId === 'split' && pageCount === 1) {
      setErrorMessage('This PDF has only 1 page. A single-page PDF document cannot be split.');
      return;
    }

    if (toolId === 'merge' && files.length < 2) {
      setErrorMessage('Please upload at least 2 PDF files to merge.');
      return;
    }

    if (toolId === 'compare' && files.length !== 2) {
      setErrorMessage('Please upload exactly 2 PDF files to compare.');
      return;
    }

    if (toolId === 'split' && !splitMode) {
      setErrorMessage('Please choose a split mode.');
      return;
    }
    if (toolId === 'rotate' && !rotateAngle) {
      setErrorMessage('Please choose a rotation angle.');
      return;
    }
    if (toolId === 'watermark' && !watermarkPosition) {
      setErrorMessage('Please choose a watermark position.');
      return;
    }
    if (toolId === 'page-numbers' && !pageNumPosition) {
      setErrorMessage('Please choose a page number position.');
      return;
    }
    if (toolId === 'organize-pdf' && !organizeMode) {
      setErrorMessage('Please choose an organize mode.');
      return;
    }
    if (toolId === 'ai-summarizer' && !summaryFormat) {
      setErrorMessage('Please choose a summary format.');
      return;
    }
    if (toolId === 'compress' && compressMode === 'exact') {
      const val = parseFloat(exactSizeInput);
      if (isNaN(val) || val <= 0) {
        setErrorMessage('Please enter a valid target size greater than 0.');
        return;
      }
      const targetBytes = targetUnit === 'MB' ? val * 1024 * 1024 : val * 1024;
      const maxFileSize = Math.max(...files.map((f) => f.size));
      if (targetBytes >= maxFileSize) {
        setErrorMessage(
          `Your PDF (${formatFileSize(maxFileSize)}) is already smaller than ${val} ${targetUnit}. Enter a smaller target size to compress.`
        );
        return;
      }
    }
    if (toolId === 'crop' && (cropLeft + cropRight >= 100 || cropTop + cropBottom >= 100)) {
      setErrorMessage('Crop margins cannot total 100% or more on either axis.');
      return;
    }

    const validatePageSpec = (rawSpec: string, allowRanges: boolean): string | null => {
      const tokens = rawSpec.split(',').map((t) => t.trim()).filter(Boolean);
      if (tokens.length === 0) return 'Please enter at least one valid page number.';
      for (const token of tokens) {
        if (allowRanges && token.includes('-')) {
          const match = /^(\d+)\s*-\s*(\d+)$/.exec(token);
          if (!match) return `Invalid range "${token}". Use format like "1-3".`;
          const a = parseInt(match[1], 10);
          const b = parseInt(match[2], 10);
          if (a < 1) return `Page numbers must start from 1 (got "${token}").`;
          if (b < a) return `Invalid range "${token}" — start page cannot be greater than end page.`;
          if (pageCount !== null && b > pageCount) {
            return `Page ${b} in "${token}" exceeds this document's ${pageCount} page(s).`;
          }
        } else {
          if (!/^\d+$/.test(token)) {
            return allowRanges
              ? `Invalid entry "${token}". Use numbers or ranges like "1-3, 5".`
              : `Invalid page number "${token}". Enter numbers separated by commas (e.g. "3, 1, 2").`;
          }
          const n = parseInt(token, 10);
          if (n < 1) return `Page numbers must start from 1 (got "${token}").`;
          if (pageCount !== null && n > pageCount) {
            return `Page ${n} is out of range (this document has ${pageCount} page(s)).`;
          }
        }
      }
      return null;
    };

    if (toolId === 'split' && splitMode === 'range') {
      const rangeErr = validatePageSpec(pageRanges, true);
      if (rangeErr) {
        setErrorMessage(rangeErr);
        return;
      }
    }
    if (toolId === 'extract-pages') {
      const extractErr = validatePageSpec(extractPageRanges, true);
      if (extractErr) {
        setErrorMessage(extractErr);
        return;
      }
    }
    if (toolId === 'remove-pages') {
      const removeErr = validatePageSpec(pageNumbers, true);
      if (removeErr) {
        setErrorMessage(removeErr);
        return;
      }
      if (pageCount !== null) {
        const selectedSet = new Set<number>();
        pageNumbers.split(',').forEach((raw) => {
          const part = raw.trim();
          if (!part) return;
          if (part.includes('-')) {
            const [aStr, bStr] = part.split('-');
            const a = parseInt(aStr.trim(), 10);
            const b = parseInt(bStr.trim(), 10);
            for (let k = Math.min(a, b); k <= Math.max(a, b); k++) selectedSet.add(k);
          } else {
            selectedSet.add(parseInt(part, 10));
          }
        });
        if (selectedSet.size >= pageCount) {
          setErrorMessage('You cannot remove all pages from the PDF. At least 1 page must remain.');
          return;
        }
      }
    }
    if (toolId === 'organize-pdf' && organizeMode === 'custom') {
      if (!pageOrder.trim()) {
        setErrorMessage('Please enter a custom page order (e.g., 3, 1, 2) or choose another mode.');
        return;
      }
      const orderErr = validatePageSpec(pageOrder, false);
      if (orderErr) {
        setErrorMessage(orderErr);
        return;
      }
    }
    if (toolId === 'rotate' && rotatePages.trim().toLowerCase() !== 'all') {
      const rotateErr = validatePageSpec(rotatePages, false);
      if (rotateErr) {
        setErrorMessage(rotateErr);
        return;
      }
    }
    if (toolId === 'watermark') {
      if (!watermarkText.trim()) {
        setErrorMessage('Please enter watermark text.');
        return;
      }
      if (isNaN(watermarkFontSize) || watermarkFontSize < 6 || watermarkFontSize > 200) {
        setErrorMessage('Watermark font size must be between 6 and 200.');
        return;
      }
    }
    if (toolId === 'page-numbers' && (isNaN(pageNumStart) || pageNumStart < 0)) {
      setErrorMessage('Start page number must be 0 or greater.');
      return;
    }
    if (toolId === 'protect' && pdfPassword.trim().length < 4) {
      setErrorMessage('Please enter a password of at least 4 characters to protect this PDF.');
      return;
    }
    if (toolId === 'sign') {
      if (signatureMode === 'draw' && !hasDrawnSignature) {
        setErrorMessage('Please draw your signature on the pad (or switch to Type Signature).');
        return;
      }
      if (!signatureText.trim()) {
        setErrorMessage('Please enter your signer name before signing.');
        return;
      }
    }

    const isAiRequired = ['ocr', 'ai-summarizer', 'translate-pdf', 'chat-pdf'].includes(toolId);
    if (isAiRequired && !geminiKey.trim()) {
      setErrorMessage('A Groq API key must be provided to use this tool. Click the "?" help icon to see how to get one.');
      return;
    }
    if (toolId === 'chat-pdf' && !chatQuestion.trim()) {
      setErrorMessage('Please enter a question about your PDF.');
      return;
    }
    if (toolId === 'header-footer' && !headerText.trim() && !footerText.trim()) {
      setErrorMessage('Please enter at least a Header or Footer text.');
      return;
    }

    // Per-tool validation
    if (toolId === 'unlock' && !pdfPassword.trim()) {
      setErrorMessage('Please enter the PDF password to unlock this document.');
      return;
    }
    if (toolId === 'protect' && !pdfPassword.trim()) {
      setErrorMessage('Please enter a password to protect this PDF.');
      return;
    }
    if (toolId === 'redact' && !redactTerm.trim()) {
      setErrorMessage('Please enter a term to redact from the PDF.');
      return;
    }
    if (toolId === 'remove-pages' && !pageNumbers.trim()) {
      setErrorMessage('Please enter page numbers to remove (e.g. "1,3,5").');
      return;
    }
    if (toolId === 'extract-pages' && !extractPageRanges.trim()) {
      setErrorMessage('Please enter page ranges to extract (e.g. "1-3,5").');
      return;
    }
    if (toolId === 'split' && splitMode === 'range' && !pageRanges.trim()) {
      setErrorMessage('Please enter page ranges for split (e.g. "1-3,4-6").');
      return;
    }

    setIsProcessing(true);
    setProgress(10);
    setErrorMessage(null);

    const interval = setInterval(() => {
      setProgress(prev => {
        // Slow down progress updates incrementally so the bar keeps moving,
        // but never hits 100% until the API response actually resolves.
        if (prev >= 98) {
          return Math.min(99, parseFloat((prev + 0.1).toFixed(1)));
        }
        const remaining = 100 - prev;
        const increment = Math.max(0.1, remaining * 0.15); // Logarithmic step
        return parseFloat((prev + increment).toFixed(1));
      });
    }, 300);

    try {
      const options: Record<string, any> = {
        // Compress
        compressMode,
        compressionPercent,
        targetSize: compressMode === 'exact' ? Math.max(1, parseFloat(exactSizeInput) || 200) : targetSize,
        targetUnit,
        // Watermark
        watermarkText, watermarkFontSize, opacity,
        // AI tools
        summaryFormat, geminiKey, geminiModel,
        // Split
        splitMode, pageRanges,
        // Rotate
        angle: rotateAngle, pages: rotatePages,
        // Remove/Extract
        pageNumbers, extractPageRanges,
        // Organize
        pageOrder: organizeMode === 'custom' ? pageOrder : organizeMode,
        // Page numbers & Watermark positions
        position: toolId === 'page-numbers' ? pageNumPosition : (toolId === 'watermark' ? watermarkPosition : undefined),
        startNumber: String(pageNumStart),
        prefix: pageNumPrefix,
        pgNumFontSize: '10',
        // Protect / Unlock
        password: pdfPassword,
        // Crop
        left: cropLeft, top: cropTop, right: cropRight, bottom: cropBottom,
        // Sign
        signatureText,
        signatureImage: signatureMode === 'draw' ? signatureDataUrl : '',
        signaturePosition,
        signaturePages,
        includeDate: includeSignDate ? 'true' : 'false',
        // Redact
        term: redactTerm,
        // Header & Footer / Resize / Translate / Chat / URL
        headerText,
        footerText,
        fontSize: hfFontSize,
        targetLang: translateLang,
        question: chatQuestion,
        url: htmlUrl.trim(),
      };

      if (toolId === 'resize-pdf') {
        options.targetSize = targetPageSize;
      }

      // For extract-pages, we forward extractPageRanges as pageRanges
      if (toolId === 'extract-pages') {
        options.pageRanges = extractPageRanges;
      }

      await onProcess(files, options);
      clearInterval(interval);
      setProgress(100);
      await new Promise(resolve => setTimeout(resolve, 800));
      setIsProcessing(false);
      setProgress(0);
    } catch (err: any) {
      clearInterval(interval);
      setIsProcessing(false);
      setProgress(0);

      let errorMsg = err.message || 'Operation failed. Please try again.';
      const lowercaseMsg = errorMsg.toLowerCase();
      if (lowercaseMsg.includes('failed to fetch') || lowercaseMsg.includes('networkerror') || lowercaseMsg.includes('load failed')) {
        errorMsg = 'Could not connect to the PDF processing server. Please check your network connection or try again later.';
      } else if (lowercaseMsg.includes('cors') || lowercaseMsg.includes('origin')) {
        errorMsg = 'Connection refused due to security configuration (CORS). Please ensure you are running in an authorized environment.';
      }

      setErrorMessage(errorMsg);
    }
  };

  const inputAccept = toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf'
    ? 'image/jpeg,image/jpg,image/png'
    : toolId === 'excel-to-pdf'
      ? '.xlsx,.xls,.xlsm,.csv,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv'
      : toolId === 'word-to-pdf'
        ? '.docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword'
        : toolId === 'powerpoint-to-pdf'
          ? '.pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint'
          : acceptedMimeTypes.join(',');

  const supportText = toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf'
    ? 'Supports JPG and PNG images (Max 15MB combined)'
    : toolId === 'word-to-pdf'
      ? 'Supports Word (.docx, .doc) documents (Max 15MB combined)'
      : toolId === 'powerpoint-to-pdf'
        ? 'Supports PowerPoint (.pptx, .ppt) presentations (Max 15MB combined)'
        : toolId === 'excel-to-pdf'
          ? 'Supports Excel (.xlsx, .xls, .csv, .ods) spreadsheets (Max 15MB combined)'
          : toolId === 'html-to-pdf'
            ? 'Supports HTML (.html) files (Max 15MB combined)'
            : 'Supports PDFs (Max 15MB combined)';



  return (
    <div className={`omnipdf-upload-container ${files.length > 0 ? 'workspace-active' : ''}`}>
      <h2 className="upload-header">{toolName}</h2>

      <input
        ref={fileInputRef}
        type="file"
        multiple={allowMultiple}
        accept={inputAccept}
        onChange={handleFileInput}
        style={{ display: 'none' }}
        id="file-input-element"
      />

      {/* Camera Live Feed */}
      {toolId === 'scan-to-pdf' && isCameraActive && (
        <div className="camera-scanner-container" style={{
          background: 'rgba(15, 23, 42, 0.8)',
          borderRadius: '16px',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          padding: '24px',
          marginBottom: '20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)',
          backdropFilter: 'blur(10px)',
        }}>
          <h3 style={{ margin: 0, fontSize: '16px', color: '#60a5fa', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ display: 'inline-block', width: '8px', height: '8px', background: '#22c55e', borderRadius: '50%' }} />
            Live Document Scanner
          </h3>
          <div style={{
            position: 'relative',
            width: '100%',
            maxWidth: '480px',
            aspectRatio: '4/3',
            background: '#000',
            borderRadius: '12px',
            overflow: 'hidden',
            boxShadow: 'inset 0 0 20px rgba(0,0,0,0.8)',
            border: '2px solid rgba(96, 165, 250, 0.2)',
          }}>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
            <canvas ref={canvasRef} style={{ display: 'none' }} />
          </div>
          <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginTop: '8px' }}>
            <button
              type="button"
              onClick={capturePhoto}
              style={{
                background: '#ef4444',
                color: '#fff',
                border: 'none',
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 15px rgba(239, 68, 68, 0.4)',
                transition: 'all 0.2s',
              }}
              title="Capture Scan Page"
              aria-label="Capture Scan Page"
            >
              <Camera24Filled style={{ width: '26px', height: '26px' }} />
            </button>
            <button
              type="button"
              onClick={toggleFacingMode}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.1)',
                padding: '8px 16px',
                borderRadius: '20px',
                cursor: 'pointer',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <ArrowSync20Regular />
                <span>Flip Camera</span>
              </span>
            </button>
            <button
              type="button"
              onClick={stopCamera}
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                color: '#f87171',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                padding: '8px 16px',
                borderRadius: '20px',
                cursor: 'pointer',
                fontSize: '13px',
              }}
            >
              Close Scanner
            </button>
          </div>
        </div>
      )}

      {/* File Drop Area */}
      {files.length === 0 && (!isCameraActive || toolId !== 'scan-to-pdf') ? (
        <>
          <div
            className="drop-zone"
            style={{
              borderColor: dragActive ? '#3b82f6' : 'rgba(255, 255, 255, 0.08)',
              background: dragActive ? 'rgba(59, 130, 246, 0.05)' : 'rgba(15, 23, 42, 0.6)',
            }}
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="upload-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <p className="drop-text">
              Drag &amp; drop files here, or <span className="browse-text">browse</span>
            </p>
            <p className="sub-text">{supportText}</p>
            {allowMultiple && <p className="sub-text">You can select multiple files</p>}
            {toolId === 'scan-to-pdf' && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setIsCameraActive(true); }}
                style={{
                  marginTop: '16px',
                  background: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
                  color: '#fff',
                  border: 'none',
                  padding: '10px 24px',
                  borderRadius: '24px',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(59, 130, 246, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                Scan with Camera
              </button>
            )}
          </div>
          {toolId === 'html-to-pdf' && (
            <div className="setting-group" style={{ marginTop: '16px', padding: '14px', borderRadius: '10px', border: '1px solid var(--colorNeutralStroke2)', background: 'var(--colorNeutralBackground2)' }}>
              <label className="setting-label">Or Convert Website URL to PDF:</label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="url"
                  placeholder="https://example.com"
                  value={htmlUrl}
                  onChange={(e) => setHtmlUrl(e.target.value)}
                  className="setting-input"
                  style={{ flex: 1, minWidth: '220px' }}
                />
                <button
                  type="button"
                  onClick={handleTriggerProcess}
                  disabled={!htmlUrl.trim() || isProcessing}
                  className="process-btn"
                  style={{ width: 'auto', padding: '0 18px', marginTop: 0 }}
                >
                  {isProcessing ? 'Converting...' : 'Convert URL'}
                </button>
              </div>
            </div>
          )}
          {renderGuide()}
        </>
      ) : (
        <div className="tool-workspace-layout-vertical">
          <div className="tool-workspace-layout">
            <div className="workspace-main-panel">
              <div className="file-list-header">
                <span>Selected Files ({files.length})</span>
                <div className="file-list-actions">
                  {files.length > 0 && toolId !== 'unlock' && toolId !== 'protect' && (
                    <button
                      type="button"
                      onClick={() => setShowPreview(!showPreview)}
                      className={`add-more-btn preview-toggle-btn ${showPreview ? 'is-active' : ''}`}
                    >
                      {showPreview ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <EyeOff20Regular />
                          <span>Hide Preview</span>
                        </span>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <Eye20Regular />
                          <span>Show Preview</span>
                        </span>
                      )}
                    </button>
                  )}
                  {toolId === 'scan-to-pdf' && !isCameraActive && (
                    <button
                      type="button"
                      onClick={() => setIsCameraActive(true)}
                      className="add-more-btn preview-toggle-btn is-active"
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Camera20Regular />
                        <span>Scan Page</span>
                      </span>
                    </button>
                  )}
                  {allowMultiple && (
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="add-more-btn">
                      + Add Files
                    </button>
                  )}
                  <button type="button" onClick={clearFiles} className="clear-btn">Clear All</button>
                </div>
              </div>
              <div className="preview-file-list">
                {files.map((file, index) => {
                  const rotation = fileRotations[file.name] || 0;
                  const fileColor = getFileColor(file);
                  const fileExt = getFileExtension(file);
                  const isSelected = selectedPreviewIndex === index;

                  return (
                    <div
                      key={index}
                      className={`preview-list-item ${isSelected ? 'selected-list-item' : ''}`}
                      onClick={() => setSelectedPreviewIndex(index)}
                    >
                      <div className="item-index-badge">{index + 1}</div>

                      <div className="item-file-badge" style={{ backgroundColor: fileColor }}>
                        {fileExt.toUpperCase() || 'FILE'}
                      </div>

                      <div className="item-details">
                        <span className="item-name" title={file.name}>{file.name}</span>
                        <span className="item-meta">{formatFileSize(file.size)}</span>
                      </div>

                      <div className="item-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => removeFile(index)}
                          className="item-action-btn delete-btn"
                          title="Remove File"
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Delete20Regular />
                            <span>Delete</span>
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="changes-sidebar">
              <div className="changes-sidebar-header">
                <h3 className="changes-sidebar-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Settings20Regular style={{ color: 'var(--colorBrandForeground1)' }} />
                  <span>Changes Box</span>
                </h3>
                <div className="changes-summary-details">
                  <div className="summary-detail-row">
                    <span>Selected files:</span>
                    <strong>{files.length}</strong>
                  </div>
                  <div className="summary-detail-row">
                    <span>Total Size:</span>
                    <strong>{formatFileSize(files.reduce((acc, f) => acc + f.size, 0))}</strong>
                  </div>
                  {pageCount !== null && (
                    <div className="summary-detail-row">
                      <span>Total Pages:</span>
                      <strong>{pageCount}</strong>
                    </div>
                  )}
                </div>
              </div>

              {(isIntelligence ||
                ['compress', 'watermark', 'split', 'rotate', 'remove-pages', 'extract-pages',
                  'organize-pdf', 'page-numbers', 'protect', 'unlock', 'ai-summarizer',
                  'crop', 'sign', 'redact'].includes(toolId)) && (
                <div className="settings-panel">
                  <h4 className="settings-title">Options Configurator</h4>

                {/* Groq API Key for intelligence tools */}
                {isIntelligence && (
                  <div className="setting-group">
                    <div className="range-builder-header">
                      <label className="setting-label" htmlFor="gemini-api-key-input">Groq API Key:</label>
                      <button
                        type="button"
                        className="api-help-icon-btn"
                        onClick={() => setShowApiHelpModal(true)}
                        title="How to get a free Groq API Key"
                        aria-label="How to get a free Groq API Key"
                      >
                        ?
                      </button>
                    </div>
                    <input
                      type="password"
                      placeholder="gsk_..."
                      value={geminiKey}
                      onChange={(e) => {
                        setGeminiKey(e.target.value);
                        localStorage.setItem('groq_api_key', e.target.value);
                      }}
                      className="setting-input"
                      id="gemini-api-key-input"
                    />
                  </div>
                )}

                {/* COMPRESS options */}
                {toolId === 'compress' && (
                  <div className="setting-group range-builder">
                    <div className="compress-mode-tabs">
                      <button
                        type="button"
                        className={`compress-mode-tab ${compressMode === 'percent' ? 'active' : ''}`}
                        onClick={() => setCompressMode('percent')}
                      >
                        By Percentage (%)
                      </button>
                      <button
                        type="button"
                        className={`compress-mode-tab ${compressMode === 'exact' ? 'active' : ''}`}
                        onClick={() => setCompressMode('exact')}
                      >
                        Exact Target Size
                      </button>
                    </div>

                    {compressMode === 'percent' ? (
                      <>
                        <div className="compress-presets-grid">
                          {[
                            { label: 'Extreme', pct: 25, desc: 'Smallest size' },
                            { label: 'Balanced', pct: 50, desc: 'Recommended' },
                            { label: 'High Quality', pct: 75, desc: 'Sharpest text' },
                          ].map((preset) => (
                            <button
                              key={preset.pct}
                              type="button"
                              className={`compress-preset-card ${compressionPercent === preset.pct ? 'active' : ''}`}
                              onClick={() => setCompressionPercent(preset.pct)}
                            >
                              <span className="compress-preset-title">{preset.label}</span>
                              <span className="compress-preset-pct">{preset.pct}%</span>
                              <span className="compress-preset-desc">{preset.desc}</span>
                            </button>
                          ))}
                        </div>

                        <div className="range-builder-header" style={{ marginTop: '4px' }}>
                          <label className="setting-label">Custom Target Ratio:</label>
                          <span className="range-page-badge">{compressionPercent}% of original</span>
                        </div>
                        <input
                          type="range"
                          min="10"
                          max="90"
                          value={compressionPercent}
                          onChange={(e) => setCompressionPercent(parseInt(e.target.value, 10))}
                          style={{
                            width: '100%',
                            accentColor: 'var(--colorBrandForeground1)',
                            cursor: 'pointer',
                            height: '6px',
                          }}
                          id="compression-slider"
                        />
                        <div className="compress-estimate-bar">
                          <span>
                            Original: <strong>{formatFileSize(files.reduce((acc, f) => acc + f.size, 0))}</strong>
                          </span>
                          <span>→</span>
                          <span>
                            Est. Output: <strong>~{formatFileSize(files.reduce((acc, f) => acc + f.size, 0) * (compressionPercent / 100))}</strong>
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="range-add-row">
                          <input
                            type="number"
                            min={1}
                            value={exactSizeInput}
                            onChange={(e) => setExactSizeInput(e.target.value.replace(/[^\d.]/g, ''))}
                            className="setting-input"
                            style={{ flex: 1 }}
                            placeholder="e.g. 200"
                            aria-label="Exact target file size"
                          />
                          <select
                            value={targetUnit}
                            onChange={(e) => setTargetUnit(e.target.value as 'KB' | 'MB')}
                            className="setting-select"
                            style={{ width: '92px' }}
                            aria-label="Size unit"
                          >
                            <option value="KB">KB</option>
                            <option value="MB">MB</option>
                          </select>
                        </div>
                        <div className="range-presets">
                          {[
                            { val: '100', unit: 'KB' as const, label: '100 KB' },
                            { val: '200', unit: 'KB' as const, label: '200 KB' },
                            { val: '500', unit: 'KB' as const, label: '500 KB' },
                            { val: '1', unit: 'MB' as const, label: '1 MB' },
                          ].map((q) => (
                            <button
                              key={q.label}
                              type="button"
                              className="range-preset-chip"
                              onClick={() => {
                                setExactSizeInput(q.val);
                                setTargetUnit(q.unit);
                              }}
                            >
                              {q.label}
                            </button>
                          ))}
                        </div>
                        <small className="setting-hint">Ideal for exam/govt portals with strict KB/MB upload limits</small>
                      </>
                    )}
                  </div>
                )}

                {/* WATERMARK options */}
                {toolId === 'watermark' && (
                  <>
                    <div className="setting-group">
                      <label className="setting-label">Watermark Text:</label>
                      <input
                        type="text"
                        placeholder="e.g. CONFIDENTIAL"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        className="setting-input"
                        id="watermark-text-input"
                      />
                    </div>
                    <div className="setting-group" style={{ marginTop: '10px' }}>
                      <label className="setting-label">Font Size:</label>
                      <input type="number" min="12" max="80" value={watermarkFontSize} onChange={(e) => setWatermarkFontSize(parseInt(e.target.value, 10) || 40)} className="setting-input" />
                    </div>
                    <div className="setting-group" style={{ marginTop: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="setting-label" style={{ marginBottom: 0 }}>Opacity:</label>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#3b82f6' }}>{Math.round(opacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0.05"
                        max="1"
                        step="0.05"
                        value={opacity}
                        onChange={(e) => setOpacity(parseFloat(e.target.value))}
                        style={{
                          width: '100%',
                          accentColor: '#3b82f6',
                          cursor: 'pointer',
                          marginTop: '8px',
                          height: '6px',
                          borderRadius: '3px',
                          background: '#1e293b',
                          outline: 'none',
                        }}
                      />
                    </div>
                    <div className="setting-group" style={{ marginTop: '10px' }}>
                      <label className="setting-label">Position Placement:</label>
                      <select value={watermarkPosition} onChange={(e) => setWatermarkPosition(e.target.value)} className="setting-select">
                        <option value="" disabled>Choose an option...</option>
                        <option value="center">Center (rotated 45°)</option>
                        <option value="top-left">Top Left (horizontal)</option>
                        <option value="top-center">Top Center (horizontal)</option>
                        <option value="top-right">Top Right (horizontal)</option>
                        <option value="bottom-left">Bottom Left (horizontal)</option>
                        <option value="bottom-center">Bottom Center (horizontal)</option>
                        <option value="bottom-right">Bottom Right (horizontal)</option>
                      </select>
                    </div>
                  </>
                )}

                {/* SPLIT options */}
                {toolId === 'split' && (
                  <>
                    <div className="setting-group">
                      <label className="setting-label">Split Mode:</label>
                      <select value={splitMode} onChange={(e) => setSplitMode(e.target.value as any)} className="setting-select">
                        <option value="" disabled>Choose an option...</option>
                        <option value="all">Every Page (one PDF per page)</option>
                        <option value="half">Split in Half (2 parts)</option>
                        <option value="range">Custom Page Ranges</option>
                      </select>
                    </div>
                    {splitMode === 'range' && (
                      <div className="setting-group range-builder" style={{ marginTop: '12px' }}>
                        <div className="range-builder-header">
                          <label className="setting-label">Custom Page Ranges</label>
                          {pageCount !== null && (
                            <span className="range-page-badge">{pageCount} pages total</span>
                          )}
                        </div>

                        {/* Quick Range Builder (From - To + Add) */}
                        <div className="range-add-row">
                          <input
                            type="number"
                            min={1}
                            max={pageCount || undefined}
                            value={rangeFrom}
                            onChange={(e) => setRangeFrom(e.target.value.replace(/[^\d]/g, ''))}
                            className="setting-input range-num-input"
                            aria-label="From page"
                            placeholder="From"
                          />
                          <span className="range-dash">to</span>
                          <input
                            type="number"
                            min={1}
                            max={pageCount || undefined}
                            value={rangeTo}
                            onChange={(e) => setRangeTo(e.target.value.replace(/[^\d]/g, ''))}
                            className="setting-input range-num-input"
                            aria-label="To page"
                            placeholder="To"
                          />
                          <button
                            type="button"
                            className="add-more-btn"
                            onClick={() => {
                              const fromNum = Math.max(1, parseInt(rangeFrom, 10) || 1);
                              const toNum = Math.max(1, parseInt(rangeTo, 10) || fromNum);
                              const start = Math.min(fromNum, toNum);
                              const end = Math.max(fromNum, toNum);
                              const clampedEnd = pageCount ? Math.min(end, pageCount) : end;
                              const clampedStart = pageCount ? Math.min(start, pageCount) : start;
                              const token = clampedStart === clampedEnd ? `${clampedStart}` : `${clampedStart}-${clampedEnd}`;
                              setPageRanges((prev) => (prev.trim() ? `${prev.trim()}, ${token}` : token));
                            }}
                          >
                            + Add
                          </button>
                        </div>

                        {/* Quick Presets */}
                        {pageCount !== null && pageCount >= 2 && (
                          <div className="range-presets">
                            <button
                              type="button"
                              className="range-preset-chip"
                              onClick={() => setPageRanges(`1, ${pageCount}`)}
                            >
                              First &amp; Last (1, {pageCount})
                            </button>
                            <button
                              type="button"
                              className="range-preset-chip"
                              onClick={() => {
                                const parts: string[] = [];
                                for (let p = 1; p <= pageCount; p += 2) {
                                  parts.push(p + 1 <= pageCount ? `${p}-${p + 1}` : `${p}`);
                                }
                                setPageRanges(parts.join(', '));
                              }}
                            >
                              Every 2 Pages
                            </button>
                            {pageCount > 5 && (
                              <button
                                type="button"
                                className="range-preset-chip"
                                onClick={() => {
                                  const parts: string[] = [];
                                  for (let p = 1; p <= pageCount; p += 5) {
                                    parts.push(Math.min(p + 4, pageCount) > p ? `${p}-${Math.min(p + 4, pageCount)}` : `${p}`);
                                  }
                                  setPageRanges(parts.join(', '));
                                }}
                              >
                                Every 5 Pages
                              </button>
                            )}
                          </div>
                        )}

                        <input
                          type="text"
                          placeholder="e.g. 1-3, 4-6, 7"
                          value={pageRanges}
                          onChange={(e) => setPageRanges(e.target.value)}
                          className="setting-input"
                        />

                        {/* Live Parsed Parts Preview */}
                        {pageRanges.trim() && (
                          <div className="range-pills-list">
                            {pageRanges
                              .split(',')
                              .map((p) => p.trim())
                              .filter(Boolean)
                              .map((part, idx) => {
                                const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
                                const a = match ? parseInt(match[1], 10) : NaN;
                                const b = match && match[2] ? parseInt(match[2], 10) : a;
                                const invalid =
                                  !match ||
                                  a < 1 ||
                                  b < a ||
                                  (pageCount !== null && b > pageCount);
                                return (
                                  <span
                                    key={`${part}-${idx}`}
                                    className={`range-pill ${invalid ? 'is-invalid' : ''}`}
                                  >
                                    Part {idx + 1}: {invalid ? `Invalid (${part})` : a === b ? `Page ${a}` : `Pages ${a}–${b}`}
                                  </span>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* ROTATE options */}
                {toolId === 'rotate' && (
                  <div className="setting-row">
                    <div className="setting-col">
                      <label className="setting-label">Rotation Angle:</label>
                      <select value={rotateAngle} onChange={(e) => setRotateAngle(e.target.value)} className="setting-select">
                        <option value="" disabled>Choose an option...</option>
                        <option value="90">90° Clockwise</option>
                        <option value="180">180° (Upside Down)</option>
                        <option value="270">270° (Counter-Clockwise)</option>
                      </select>
                    </div>
                    <div className="setting-col">
                      <label className="setting-label">Pages:</label>
                      <input type="text" placeholder="all  OR  1,3,5" value={rotatePages} onChange={(e) => setRotatePages(e.target.value)} className="setting-input" />
                      <small className="setting-hint">Use "all" or comma-separated page numbers</small>
                    </div>
                  </div>
                )}

                {/* REMOVE PAGES options */}
                {toolId === 'remove-pages' && (
                  <div className="setting-group range-builder">
                    <div className="range-builder-header">
                      <label className="setting-label">Pages to Remove</label>
                      {pageCount !== null && (
                        <span className="range-page-badge">{pageCount} pages total</span>
                      )}
                    </div>

                    {pageCount !== null && pageCount >= 1 && (
                      <div className="range-presets">
                        <button type="button" className="range-preset-chip" onClick={() => setPageNumbers('1')}>
                          First Page
                        </button>
                        <button type="button" className="range-preset-chip" onClick={() => setPageNumbers(`${pageCount}`)}>
                          Last Page
                        </button>
                        <button
                          type="button"
                          className="range-preset-chip"
                          onClick={() => {
                            const odds = Array.from({ length: pageCount }, (_, i) => i + 1).filter(p => p % 2 === 1);
                            setPageNumbers(odds.join(', '));
                          }}
                        >
                          Odd Pages
                        </button>
                        <button
                          type="button"
                          className="range-preset-chip"
                          onClick={() => {
                            const evens = Array.from({ length: pageCount }, (_, i) => i + 1).filter(p => p % 2 === 0);
                            setPageNumbers(evens.join(', '));
                          }}
                        >
                          Even Pages
                        </button>
                        {pageNumbers && (
                          <button type="button" className="range-preset-chip" onClick={() => setPageNumbers('')}>
                            Clear
                          </button>
                        )}
                      </div>
                    )}

                    {/* Quick Range Builder (From - To + Add) */}
                    <div className="range-add-row">
                      <input
                        type="number"
                        min={1}
                        max={pageCount || undefined}
                        value={rangeFrom}
                        onChange={(e) => setRangeFrom(e.target.value.replace(/[^\d]/g, ''))}
                        className="setting-input range-num-input"
                        aria-label="From page"
                      />
                      <span className="range-dash">to</span>
                      <input
                        type="number"
                        min={1}
                        max={pageCount || undefined}
                        value={rangeTo}
                        onChange={(e) => setRangeTo(e.target.value.replace(/[^\d]/g, ''))}
                        className="setting-input range-num-input"
                        aria-label="To page"
                      />
                      <button
                        type="button"
                        className="add-more-btn"
                        onClick={() => {
                          const fromNum = Math.max(1, parseInt(rangeFrom, 10) || 1);
                          const toNum = Math.max(1, parseInt(rangeTo, 10) || fromNum);
                          const start = Math.min(fromNum, toNum);
                          const end = Math.max(fromNum, toNum);
                          const clampedEnd = pageCount ? Math.min(end, pageCount) : end;
                          const clampedStart = pageCount ? Math.min(start, pageCount) : start;
                          const token = clampedStart === clampedEnd ? `${clampedStart}` : `${clampedStart}-${clampedEnd}`;
                          setPageNumbers((prev) => (prev.trim() ? `${prev.trim()}, ${token}` : token));
                        }}
                      >
                        + Add Range
                      </button>
                    </div>

                    {pageCount !== null && pageCount <= 40 && (
                      <div className="page-chip-grid">
                        {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
                          const selectedSet = new Set<number>();
                          pageNumbers.split(',').forEach((raw) => {
                            const part = raw.trim();
                            if (!part) return;
                            if (part.includes('-')) {
                              const [aStr, bStr] = part.split('-');
                              const a = parseInt(aStr.trim(), 10);
                              const b = parseInt(bStr.trim(), 10);
                              if (!isNaN(a) && !isNaN(b)) {
                                for (let k = Math.min(a, b); k <= Math.max(a, b); k++) selectedSet.add(k);
                              }
                            } else {
                              const n = parseInt(part, 10);
                              if (!isNaN(n)) selectedSet.add(n);
                            }
                          });
                          const isSelected = selectedSet.has(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              className={`page-chip ${isSelected ? 'selected-danger' : ''}`}
                              onClick={() => {
                                if (isSelected) selectedSet.delete(p);
                                else selectedSet.add(p);
                                setPageNumbers(Array.from(selectedSet).sort((a, b) => a - b).join(', '));
                              }}
                              aria-pressed={isSelected}
                            >
                              {p}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <input
                      type="text"
                      placeholder="e.g. 1-3, 5, 7-9"
                      value={pageNumbers}
                      onChange={(e) => setPageNumbers(e.target.value)}
                      className="setting-input"
                    />
                    <small className="setting-hint">Click page numbers, add a range (1-5), or type comma-separated pages</small>
                  </div>
                )}

                {/* EXTRACT PAGES options */}
                {toolId === 'extract-pages' && (
                  <div className="setting-group range-builder">
                    <div className="range-builder-header">
                      <label className="setting-label">Pages to Extract</label>
                      {pageCount !== null && (
                        <span className="range-page-badge">{pageCount} pages total</span>
                      )}
                    </div>

                    {pageCount !== null && pageCount >= 1 && (
                      <div className="range-presets">
                        <button type="button" className="range-preset-chip" onClick={() => setExtractPageRanges('1')}>
                          First Page
                        </button>
                        <button type="button" className="range-preset-chip" onClick={() => setExtractPageRanges(`${pageCount}`)}>
                          Last Page
                        </button>
                        <button
                          type="button"
                          className="range-preset-chip"
                          onClick={() => {
                            const odds = Array.from({ length: pageCount }, (_, i) => i + 1).filter(p => p % 2 === 1);
                            setExtractPageRanges(odds.join(', '));
                          }}
                        >
                          Odd Pages
                        </button>
                        <button
                          type="button"
                          className="range-preset-chip"
                          onClick={() => {
                            const evens = Array.from({ length: pageCount }, (_, i) => i + 1).filter(p => p % 2 === 0);
                            setExtractPageRanges(evens.join(', '));
                          }}
                        >
                          Even Pages
                        </button>
                        {extractPageRanges && (
                          <button type="button" className="range-preset-chip" onClick={() => setExtractPageRanges('')}>
                            Clear
                          </button>
                        )}
                      </div>
                    )}

                    {/* Quick Range Builder (From - To + Add) */}
                    <div className="range-add-row">
                      <input
                        type="number"
                        min={1}
                        max={pageCount || undefined}
                        value={rangeFrom}
                        onChange={(e) => setRangeFrom(e.target.value.replace(/[^\d]/g, ''))}
                        className="setting-input range-num-input"
                        aria-label="From page"
                      />
                      <span className="range-dash">to</span>
                      <input
                        type="number"
                        min={1}
                        max={pageCount || undefined}
                        value={rangeTo}
                        onChange={(e) => setRangeTo(e.target.value.replace(/[^\d]/g, ''))}
                        className="setting-input range-num-input"
                        aria-label="To page"
                      />
                      <button
                        type="button"
                        className="add-more-btn"
                        onClick={() => {
                          const fromNum = Math.max(1, parseInt(rangeFrom, 10) || 1);
                          const toNum = Math.max(1, parseInt(rangeTo, 10) || fromNum);
                          const start = Math.min(fromNum, toNum);
                          const end = Math.max(fromNum, toNum);
                          const clampedEnd = pageCount ? Math.min(end, pageCount) : end;
                          const clampedStart = pageCount ? Math.min(start, pageCount) : start;
                          const token = clampedStart === clampedEnd ? `${clampedStart}` : `${clampedStart}-${clampedEnd}`;
                          setExtractPageRanges((prev) => (prev.trim() ? `${prev.trim()}, ${token}` : token));
                        }}
                      >
                        + Add Range
                      </button>
                    </div>

                    {pageCount !== null && pageCount <= 40 && (
                      <div className="page-chip-grid">
                        {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
                          const selectedSet = new Set<number>();
                          extractPageRanges.split(',').forEach((raw) => {
                            const part = raw.trim();
                            if (!part) return;
                            if (part.includes('-')) {
                              const [aStr, bStr] = part.split('-');
                              const a = parseInt(aStr.trim(), 10);
                              const b = parseInt(bStr.trim(), 10);
                              if (!isNaN(a) && !isNaN(b)) {
                                for (let k = Math.min(a, b); k <= Math.max(a, b); k++) selectedSet.add(k);
                              }
                            } else {
                              const n = parseInt(part, 10);
                              if (!isNaN(n)) selectedSet.add(n);
                            }
                          });
                          const isSelected = selectedSet.has(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              className={`page-chip ${isSelected ? 'selected' : ''}`}
                              onClick={() => {
                                if (isSelected) selectedSet.delete(p);
                                else selectedSet.add(p);
                                setExtractPageRanges(Array.from(selectedSet).sort((a, b) => a - b).join(', '));
                              }}
                              aria-pressed={isSelected}
                            >
                              {p}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <input
                      type="text"
                      placeholder="e.g. 1-3, 5, 7-9"
                      value={extractPageRanges}
                      onChange={(e) => setExtractPageRanges(e.target.value)}
                      className="setting-input"
                    />
                    <small className="setting-hint">Click page numbers, add a range (1-5), or type ranges (1-3, 5)</small>
                  </div>
                )}

                {/* ORGANIZE PDF options */}
                {toolId === 'organize-pdf' && (
                  <>
                    <div className="setting-group">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="setting-label">Page Order Mode:</label>
                        {pageCount !== null && (
                          <span style={{ fontSize: '11px', fontWeight: 'bold', color: '#60a5fa' }}>
                            Detected {pageCount} pages
                          </span>
                        )}
                      </div>
                      <select
                        value={organizeMode}
                        onChange={(e) => setOrganizeMode(e.target.value as any)}
                        className="setting-select"
                      >
                        <option value="" disabled>Choose an option...</option>
                        <option value="reverse">
                          {pageCount !== null ? `Down to Up (${pageCount} to 1)` : 'Down to Up (Reverse Pages)'}
                        </option>
                        <option value="normal">
                          {pageCount !== null ? `Up to Down (1 to ${pageCount})` : 'Up to Down (Keep Original Order)'}
                        </option>
                        <option value="custom">Custom Page Order</option>
                      </select>
                    </div>
                    {organizeMode === 'custom' && (
                      <div className="setting-group" style={{ marginTop: '10px' }}>
                        <label className="setting-label">
                          New Page Order (e.g. "3,1,2" for {pageCount || 3}-page PDF):
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 3,1,2"
                          value={pageOrder}
                          onChange={(e) => setPageOrder(e.target.value)}
                          className="setting-input"
                        />
                        <small className="setting-hint">
                          Comma-separated 1-indexed page numbers in desired order.
                        </small>
                      </div>
                    )}
                  </>
                )}

                {/* PAGE NUMBERS options */}
                {toolId === 'page-numbers' && (
                  <>
                    <div className="setting-row">
                      <div className="setting-col" style={{ flex: 2 }}>
                        <label className="setting-label">Position:</label>
                        <select value={pageNumPosition} onChange={(e) => setPageNumPosition(e.target.value)} className="setting-select">
                          <option value="" disabled>Choose an option...</option>
                          <option value="bottom-center">Bottom Center</option>
                          <option value="bottom-left">Bottom Left</option>
                          <option value="bottom-right">Bottom Right</option>
                          <option value="top-center">Top Center</option>
                          <option value="top-left">Top Left</option>
                          <option value="top-right">Top Right</option>
                        </select>
                      </div>
                      <div className="setting-col">
                        <label className="setting-label">Start Number:</label>
                        <input type="number" min="0" value={pageNumStart} onChange={(e) => setPageNumStart(parseInt(e.target.value, 10) || 1)} className="setting-input" />
                      </div>
                    </div>
                    <div className="setting-group" style={{ marginTop: '10px' }}>
                      <label className="setting-label">Prefix (optional, e.g. "Page "):</label>
                      <input type="text" placeholder="Page " value={pageNumPrefix} onChange={(e) => setPageNumPrefix(e.target.value)} className="setting-input" />
                    </div>
                  </>
                )}

                {/* PROTECT options */}
                {toolId === 'protect' && (
                  <div className="setting-group">
                    <label className="setting-label">Password to Encrypt PDF:</label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter encryption password..."
                        value={pdfPassword}
                        onChange={(e) => setPdfPassword(e.target.value)}
                        className="setting-input"
                        id="protect-password-input"
                        style={{ paddingRight: '40px' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        style={{
                          position: 'absolute',
                          right: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#64748b',
                          display: 'flex',
                          alignItems: 'center',
                          padding: 0
                        }}
                        title={showPassword ? "Hide Password" : "Show Password"}
                      >
                        {showPassword ? (
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                            <line x1="1" y1="1" x2="23" y2="23" />
                          </svg>
                        ) : (
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </button>
                    </div>
                    <small className="setting-hint">⚠️ Note: Make sure to remember this password; it will be required to open the PDF. Uses strong AES-256 encryption.</small>
                  </div>
                )}

                {/* UNLOCK options */}
                {toolId === 'unlock' && (
                  <div className="setting-group">
                    <label className="setting-label">PDF Password to Unlock:</label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter password to unlock PDF..."
                        value={pdfPassword}
                        onChange={(e) => setPdfPassword(e.target.value)}
                        className="setting-input"
                        id="unlock-password-input"
                        style={{ paddingRight: '40px' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        style={{
                          position: 'absolute',
                          right: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#64748b',
                          display: 'flex',
                          alignItems: 'center',
                          padding: 0
                        }}
                        title={showPassword ? "Hide Password" : "Show Password"}
                      >
                        {showPassword ? (
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                            <line x1="1" y1="1" x2="23" y2="23" />
                          </svg>
                        ) : (
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </button>
                    </div>
                    <small className="setting-hint">⚠️ Note: Enter the password that was used to protect this PDF document.</small>
                  </div>
                )}

                {/* AI Summarizer format */}
                {toolId === 'ai-summarizer' && (
                  <div className="setting-group">
                    <label className="setting-label">Summary Format:</label>
                    <select value={summaryFormat} onChange={(e) => setSummaryFormat(e.target.value as any)} className="setting-select" id="summary-format-select">
                      <option value="" disabled>Choose an option...</option>
                      <option value="bullets">Key Bullet Points</option>
                      <option value="paragraph">Fluid Narrative Summary</option>
                    </select>
                  </div>
                )}



                {/* CROP options */}
                {toolId === 'crop' && (
                  <div className="setting-group">
                    <label className="setting-label">Crop Margins (percentage):</label>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ fontSize: '11px', color: '#64748b' }}>Left (%)</label>
                        <input type="number" min="0" max="49" value={cropLeft} onChange={(e) => setCropLeft(parseInt(e.target.value, 10) || 0)} className="setting-input" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ fontSize: '11px', color: '#64748b' }}>Top (%)</label>
                        <input type="number" min="0" max="49" value={cropTop} onChange={(e) => setCropTop(parseInt(e.target.value, 10) || 0)} className="setting-input" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ fontSize: '11px', color: '#64748b' }}>Right (%)</label>
                        <input type="number" min="0" max="49" value={cropRight} onChange={(e) => setCropRight(parseInt(e.target.value, 10) || 0)} className="setting-input" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ fontSize: '11px', color: '#64748b' }}>Bottom (%)</label>
                        <input type="number" min="0" max="49" value={cropBottom} onChange={(e) => setCropBottom(parseInt(e.target.value, 10) || 0)} className="setting-input" />
                      </div>
                    </div>
                  </div>
                )}


                {/* SIGN options */}
                {toolId === 'sign' && (
                  <div className="setting-group" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setSignatureMode('draw')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: `1px solid ${signatureMode === 'draw' ? 'var(--colorBrandForeground1)' : 'var(--colorNeutralStroke1)'}`,
                          background: signatureMode === 'draw' ? 'var(--colorBrandBackground2)' : 'transparent',
                          color: signatureMode === 'draw' ? 'var(--colorBrandForeground1)' : 'var(--colorNeutralForeground1)',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                        }}
                      >
                        Draw Signature
                      </button>
                      <button
                        type="button"
                        onClick={() => setSignatureMode('type')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: `1px solid ${signatureMode === 'type' ? 'var(--colorBrandForeground1)' : 'var(--colorNeutralStroke1)'}`,
                          background: signatureMode === 'type' ? 'var(--colorBrandBackground2)' : 'transparent',
                          color: signatureMode === 'type' ? 'var(--colorBrandForeground1)' : 'var(--colorNeutralForeground1)',
                          fontWeight: 600,
                          fontSize: '13px',
                          cursor: 'pointer',
                        }}
                      >
                        Type Signature
                      </button>
                    </div>

                    {signatureMode === 'draw' && (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <span className="setting-label" style={{ margin: 0 }}>Draw on pad:</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {['#0F172A', '#1D4ED8'].map((ink) => (
                              <button
                                key={ink}
                                type="button"
                                onClick={() => setSignatureInk(ink)}
                                aria-label={`Ink ${ink}`}
                                style={{
                                  width: '18px',
                                  height: '18px',
                                  borderRadius: '50%',
                                  backgroundColor: ink,
                                  border: signatureInk === ink ? '2px solid var(--colorBrandForeground1)' : '1px solid var(--colorNeutralStroke1)',
                                  cursor: 'pointer',
                                  padding: 0,
                                }}
                              />
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                const c = sigCanvasRef.current;
                                if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                                setHasDrawnSignature(false);
                                setSignatureDataUrl('');
                              }}
                              style={{
                                fontSize: '12px',
                                padding: '3px 8px',
                                borderRadius: '4px',
                                border: '1px solid var(--colorNeutralStroke1)',
                                background: 'transparent',
                                color: 'var(--colorNeutralForeground2)',
                                cursor: 'pointer',
                              }}
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                        <canvas
                          ref={sigCanvasRef}
                          width={340}
                          height={110}
                          style={{
                            width: '100%',
                            height: '110px',
                            background: '#ffffff',
                            border: '1px dashed var(--colorNeutralStroke1)',
                            borderRadius: '8px',
                            touchAction: 'none',
                            cursor: 'crosshair',
                            display: 'block',
                          }}
                          onPointerDown={(e) => {
                            const c = sigCanvasRef.current;
                            if (!c) return;
                            const ctx = c.getContext('2d');
                            if (!ctx) return;
                            const rect = c.getBoundingClientRect();
                            const scaleX = c.width / rect.width;
                            const scaleY = c.height / rect.height;
                            ctx.strokeStyle = signatureInk;
                            ctx.lineWidth = 2.4;
                            ctx.lineCap = 'round';
                            ctx.lineJoin = 'round';
                            ctx.beginPath();
                            ctx.moveTo((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);
                            isDrawingSigRef.current = true;
                            setHasDrawnSignature(true);
                            e.currentTarget.setPointerCapture(e.pointerId);
                          }}
                          onPointerMove={(e) => {
                            if (!isDrawingSigRef.current) return;
                            const c = sigCanvasRef.current;
                            if (!c) return;
                            const ctx = c.getContext('2d');
                            if (!ctx) return;
                            const rect = c.getBoundingClientRect();
                            const scaleX = c.width / rect.width;
                            const scaleY = c.height / rect.height;
                            ctx.lineTo((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);
                            ctx.stroke();
                          }}
                          onPointerUp={() => {
                            if (!isDrawingSigRef.current) return;
                            isDrawingSigRef.current = false;
                            const c = sigCanvasRef.current;
                            if (c) {
                              setSignatureDataUrl(c.toDataURL('image/png'));
                            }
                          }}
                        />
                      </div>
                    )}

                    <div>
                      <label className="setting-label">Signer Name:</label>
                      <input
                        type="text"
                        placeholder="e.g. John Doe"
                        value={signatureText}
                        onChange={(e) => setSignatureText(e.target.value)}
                        className="setting-input"
                        id="signature-text-input"
                      />
                    </div>

                    {signatureMode === 'type' && signatureText.trim() && (
                      <div
                        style={{
                          padding: '10px 14px',
                          background: '#ffffff',
                          color: '#0F172A',
                          borderRadius: '8px',
                          border: '1px solid var(--colorNeutralStroke2)',
                          textAlign: 'center',
                          fontFamily: "'Brush Script MT', 'Segoe Script', Georgia, serif",
                          fontStyle: 'italic',
                          fontSize: '22px',
                        }}
                      >
                        {signatureText}
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <div>
                        <label className="setting-label">Position:</label>
                        <select
                          className="setting-input"
                          value={signaturePosition}
                          onChange={(e) => setSignaturePosition(e.target.value as 'bottom-right' | 'bottom-left' | 'bottom-center')}
                        >
                          <option value="bottom-right">Bottom Right</option>
                          <option value="bottom-center">Bottom Center</option>
                          <option value="bottom-left">Bottom Left</option>
                        </select>
                      </div>
                      <div>
                        <label className="setting-label">Apply To:</label>
                        <select
                          className="setting-input"
                          value={signaturePages}
                          onChange={(e) => setSignaturePages(e.target.value as 'last' | 'first' | 'all')}
                        >
                          <option value="last">Last Page</option>
                          <option value="first">First Page</option>
                          <option value="all">All Pages</option>
                        </select>
                      </div>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={includeSignDate}
                        onChange={(e) => setIncludeSignDate(e.target.checked)}
                      />
                      <span>Include signing date stamp</span>
                    </label>
                  </div>
                )}

                {/* REDACT options */}
                {toolId === 'redact' && (
                  <div className="setting-group">
                    <label className="setting-label">Term to Redact (blackout):</label>
                    <input
                      type="text"
                      placeholder="e.g. Email, SSN, confidential info..."
                      value={redactTerm}
                      onChange={(e) => setRedactTerm(e.target.value)}
                      className="setting-input"
                      id="redact-term-input"
                    />
                  </div>
                )}

                {/* HEADER & FOOTER options */}
                {toolId === 'header-footer' && (
                  <div className="setting-group" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div>
                      <label className="setting-label">Header Text (optional):</label>
                      <input
                        type="text"
                        placeholder="e.g. Confidential Document"
                        value={headerText}
                        onChange={(e) => setHeaderText(e.target.value)}
                        className="setting-input"
                      />
                    </div>
                    <div>
                      <label className="setting-label">Footer Text (supports {'{page}'} and {'{total}'}):</label>
                      <input
                        type="text"
                        placeholder="e.g. Page {page} of {total}"
                        value={footerText}
                        onChange={(e) => setFooterText(e.target.value)}
                        className="setting-input"
                      />
                    </div>
                    <div>
                      <label className="setting-label">Font Size (pt):</label>
                      <input
                        type="number"
                        min={7}
                        max={18}
                        value={hfFontSize}
                        onChange={(e) => setHfFontSize(Number(e.target.value) || 10)}
                        className="setting-input"
                      />
                    </div>
                  </div>
                )}

                {/* RESIZE TO A4 options */}
                {toolId === 'resize-pdf' && (
                  <div className="setting-group">
                    <label className="setting-label">Target Page Size:</label>
                    <select
                      className="setting-input"
                      value={targetPageSize}
                      onChange={(e) => setTargetPageSize(e.target.value)}
                    >
                      <option value="a4-portrait">A4 Portrait (595 x 842 pt)</option>
                      <option value="a4-landscape">A4 Landscape (842 x 595 pt)</option>
                      <option value="letter-portrait">US Letter Portrait</option>
                      <option value="letter-landscape">US Letter Landscape</option>
                    </select>
                  </div>
                )}

                {/* TRANSLATE PDF options */}
                {toolId === 'translate-pdf' && (
                  <div className="setting-group">
                    <label className="setting-label">Target Language:</label>
                    <select
                      className="setting-input"
                      value={translateLang}
                      onChange={(e) => setTranslateLang(e.target.value)}
                    >
                      <option value="Hindi">Hindi</option>
                      <option value="Bengali">Bengali</option>
                      <option value="English">English</option>
                      <option value="Spanish">Spanish</option>
                      <option value="French">French</option>
                      <option value="German">German</option>
                      <option value="Arabic">Arabic</option>
                      <option value="Japanese">Japanese</option>
                    </select>
                  </div>
                )}

                {/* CHAT WITH PDF options */}
                {toolId === 'chat-pdf' && (
                  <div className="setting-group">
                    <label className="setting-label">Ask a Question about this PDF:</label>
                    <textarea
                      rows={3}
                      placeholder="e.g. What are the key takeaways or payment terms in this PDF?"
                      value={chatQuestion}
                      onChange={(e) => setChatQuestion(e.target.value)}
                      className="setting-input"
                      style={{ resize: 'vertical', minHeight: '72px' }}
                    />
                  </div>
                )}
              </div>
              )}

              {/* Process Button */}
              {!isProcessing && (
                <button onClick={handleTriggerProcess} className="process-btn" id="process-btn">
                  <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                    <Flash20Filled />
                    <span>Process &amp; Download</span>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showApiHelpModal && (
        <div
          className="privacy-modal-overlay"
          onClick={() => setShowApiHelpModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-help-title"
        >
          <div className="privacy-modal-content api-help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="privacy-modal-header">
              <h3 id="api-help-title">How to Get a Free Groq API Key</h3>
              <button
                type="button"
                className="close-modal-btn"
                onClick={() => setShowApiHelpModal(false)}
                aria-label="Close Help"
              >
                &times;
              </button>
            </div>
            <div className="privacy-modal-body">
              <p>Groq provides ultra-fast free inference using Qwen 3.8 27B:</p>
              <ol className="api-help-steps">
                <li>Open <strong>console.groq.com</strong> and sign in with Google or GitHub.</li>
                <li>Go to <strong>API Keys</strong> (<a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">console.groq.com/keys</a>) and click <strong>Create API Key</strong>.</li>
                <li>Copy the key starting with <code>gsk_...</code>.</li>
                <li>Paste it into the <strong>Groq API Key</strong> box — it stays saved in your browser only.</li>
              </ol>
            </div>
            <div className="privacy-modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
                style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
              >
                Open console.groq.com/keys ↗
              </a>
              <button
                type="button"
                className="action-btn-primary"
                onClick={() => setShowApiHelpModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showPreview && files.length > 0 && files[selectedPreviewIndex] && toolId !== 'unlock' && toolId !== 'protect' && (
        <div className="privacy-modal-overlay" onClick={() => setShowPreview(false)}>
          <div className="privacy-modal-content output-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="privacy-modal-header">
              <h3>Preview: {files[selectedPreviewIndex].name}</h3>
              <button
                type="button"
                className="close-modal-btn"
                onClick={() => setShowPreview(false)}
                aria-label="Close Preview"
              >
                &times;
              </button>
            </div>
            <div className="output-preview-body">
              {renderBigPreview(files[selectedPreviewIndex])}
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div
          className="error-modal-overlay"
          onClick={() => setErrorMessage(null)}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="error-modal-title"
        >
          <div className="error-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="error-modal-icon" aria-hidden="true"><Warning20Regular style={{ width: '28px', height: '28px' }} /></div>
            <h3 id="error-modal-title" className="error-modal-title">Action Required</h3>
            <p className="error-modal-message">{errorMessage}</p>
            <button
              type="button"
              className="btn-primary error-modal-btn"
              onClick={() => setErrorMessage(null)}
              autoFocus
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* ─── Premium Glassmorphic Loading Overlays ─── */}
      {isProcessing && (
        <div className="web-loading-overlay">
          <div className="web-loading-card">
            <div className="web-loading-spinner-wrapper">
              <div className="web-loading-spinner-outer" />
              <div className="web-loading-spinner-inner" />
              <div className="web-loading-spinner-icon">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              </div>
            </div>
            <h3 className="web-loading-title">Processing {toolName}</h3>
            <p className="web-loading-subtitle">
              {progress < 30
                ? 'Uploading files securely...'
                : progress < 70
                  ? 'Performing PDF operations...'
                  : 'Packaging results for download...'}
            </p>
            <div className="web-loading-progress-container">
              <div className="web-loading-progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="web-loading-progress-text">{Math.round(progress)}%</div>
          </div>
        </div>
      )}

      {isFileLoading && (
        <div className="web-loading-overlay">
          <div className="web-loading-card" style={{ maxWidth: '380px', padding: '30px 24px' }}>
            <div className="web-loading-spinner-wrapper" style={{ width: '80px', height: '80px', marginBottom: '20px' }}>
              <div className="web-loading-spinner-outer" style={{ borderWidth: '3px' }} />
              <div className="web-loading-spinner-inner" style={{ borderWidth: '2px' }} />
              <div className="web-loading-spinner-icon" style={{ fontSize: '22px' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>
            </div>
            <h3 className="web-loading-title" style={{ fontSize: '18px' }}>Preparing Files</h3>
            <p className="web-loading-subtitle" style={{ fontSize: '13px', marginBottom: '0', color: '#94a3b8' }}>
              {fileLoadingMessage || 'Reading file metadata...'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
