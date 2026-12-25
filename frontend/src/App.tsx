import { useState, useEffect, useCallback, useRef } from 'react';
import JSZip from 'jszip';
import {
  DocumentAdd24Filled,
  Cut24Filled,
  DocumentDismiss24Filled,
  Bookmark24Filled,
  Grid24Filled,
  Camera24Filled,
  ArrowMinimize24Filled,
  Wrench24Filled,
  ScanText24Filled,
  Image24Filled,
  DocumentText24Filled,
  SlideText24Filled,
  Table24Filled,
  Code24Filled,
  ImageMultiple24Filled,
  DocumentEdit24Filled,
  SlideLayout24Filled,
  TableSimple24Filled,
  Archive24Filled,
  ArrowRotateClockwise24Filled,
  NumberSymbolSquare24Filled,
  Drop24Filled,
  Crop24Filled,
  Form24Filled,
  LockOpen24Filled,
  LockClosed24Filled,
  Signature24Filled,
  EyeOff24Filled,
  DocumentSplitHint24Filled,
  Sparkle24Filled,
  Eye20Regular,
  ArrowDownload20Regular,
  FolderZip20Regular,
  WeatherSunny20Regular,
  WeatherMoon20Regular,
  Translate24Filled,
  Chat24Filled,
  DocumentHeader24Filled,
  DarkTheme24Filled,
  FullScreenMaximize24Filled,
} from '@fluentui/react-icons';
import { FileUploadZone } from './components/FileUploadZone';
import { OmniPdfApi } from './services/api';
import { compressPdfInBrowser } from './services/compressPdf';

type ToastType = 'success' | 'error' | 'warning' | 'info';
interface Toast {
  id: number;
  type: ToastType;
  title: string;
  message: string;
  exiting?: boolean;
}

interface Tool {
  id: string;
  name: string;
  description: string;
  category: 'organize' | 'optimize' | 'convert_to' | 'convert_from' | 'edit' | 'security' | 'intelligence' | 'workflow';
  iconColor: string;
  iconPath: JSX.Element;
}

export default function App() {
  const [showLandingPage, setShowLandingPage] = useState<boolean>(() => {
    const h = window.location.hash.replace('#', '');
    if (!h || h === 'home') return true;
    return false;
  });
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<string>(() => {
    return sessionStorage.getItem('omnipdf-active-tab') || 'All';
  });
  const [selectedTool, setSelectedTool] = useState<Tool | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [openDropdown, setOpenDropdown] = useState<'convert' | 'alltools' | null>(null);
  const [landingCategory, setLandingCategory] = useState<string>('all');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [isLandingMobileMenuOpen, setIsLandingMobileMenuOpen] = useState<boolean>(false);
  const [isSwitchDropdownOpen, setIsSwitchDropdownOpen] = useState<boolean>(false);
  const [serverWaitState, setServerWaitState] = useState<{ mode: 'none' | 'waking' | 'queue'; activeJobs: number }>({
    mode: 'none',
    activeJobs: 0,
  });
  const [outputPreviewModal, setOutputPreviewModal] = useState<{ url: string; fileName: string } | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('omnipdf-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('omnipdf-theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSwitchDropdownOpen(false);
        setOpenDropdown(null);
        setShowPrivacyModal(false);
        setShowTermsModal(false);
        setIsMobileMenuOpen(false);
        setIsLandingMobileMenuOpen(false);
        setOutputPreviewModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ── Toast Notification System ────────────────────────────────────────────
  const [toasts, setToasts] = useState<Toast[]>([]);
  let toastCounter = 0;

  const showToast = useCallback((type: ToastType, title: string, message = '') => {
    const id = Date.now() + toastCounter++;
    setToasts(prev => [...prev, { id, type, title, message }]);
    // Auto-remove after 4.3s (4s progress + 0.3s exit animation)
    setTimeout(() => {
      setToasts(prev => prev.map(t => t.id === id ? { ...t, exiting: true } : t));
      setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 350);
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts(prev => prev.map(t => t.id === id ? { ...t, exiting: true } : t));
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 350);
  }, []);

  const toastIcons: Record<ToastType, string> = {
    success: '✓',
    error: '✕',
    warning: '!',
    info: 'i',
  };
  const toastTitles: Record<ToastType, string> = {
    success: 'Success',
    error: 'Error',
    warning: 'Warning',
    info: 'Info',
  };

  // Dedicated state for processed results to render the success/download page
  const [processedResult, setProcessedResult] = useState<{
    toolName: string;
    fileName: string;
    successMessage: string;
    actionText: string;
    downloadUrl?: string;
    summary?: string;
    fileNameToDownload?: string;
    files?: { fileName: string; downloadUrl: string; }[];
  } | null>(null);

  // Force-close dropdowns on tool click
  const closeDropdowns = () => setOpenDropdown(null);

  const tabs = [
    'All',
    'Workflows',
    'Organize PDF',
    'Optimize PDF',
    'Convert to PDF',
    'Convert from PDF',
    'Edit PDF',
    'PDF Security',
    'PDF Intelligence'
  ];

  const tools: Tool[] = [
    // Organize PDF
    {
      id: 'merge',
      name: 'Merge PDF',
      description: 'Combine PDFs in the order you want with the easiest PDF merger available.',
      category: 'organize',
      iconColor: '#f97316',
      iconPath: <DocumentAdd24Filled />
    },
    {
      id: 'split',
      name: 'Split PDF',
      description: 'Separate one page or a whole set for easy conversion into independent PDF files.',
      category: 'organize',
      iconColor: '#f97316',
      iconPath: <Cut24Filled />
    },
    {
      id: 'remove-pages',
      name: 'Remove Pages',
      description: 'Delete PDF pages from your file to keep only what you need.',
      category: 'organize',
      iconColor: '#f97316',
      iconPath: <DocumentDismiss24Filled />
    },
    {
      id: 'extract-pages',
      name: 'Extract Pages',
      description: 'Extract specific pages from your PDF file and save them as a new document.',
      category: 'organize',
      iconColor: '#f97316',
      iconPath: <Bookmark24Filled />
    },
    {
      id: 'organize-pdf',
      name: 'Organize PDF',
      description: 'Sort pages of your PDF file however you like. Delete PDF pages or add PDF pages.',
      category: 'organize',
      iconColor: '#f97316',
      iconPath: <Grid24Filled />
    },
    {
      id: 'scan-to-pdf',
      name: 'Scan to PDF',
      description: 'Capture document scans from your mobile device and send them instantly to your browser.',
      category: 'organize',
      iconColor: '#f97316',
      iconPath: <Camera24Filled />
    },
    // Optimize PDF
    {
      id: 'compress',
      name: 'Compress PDF',
      description: 'Reduce file size while optimizing for maximal PDF quality.',
      category: 'optimize',
      iconColor: '#22c55e',
      iconPath: <ArrowMinimize24Filled />
    },
    {
      id: 'repair',
      name: 'Repair PDF',
      description: 'Repair a damaged PDF and recover data from corrupt PDF. Fix PDF files.',
      category: 'optimize',
      iconColor: '#22c55e',
      iconPath: <Wrench24Filled />
    },
    {
      id: 'ocr',
      name: 'OCR PDF',
      description: 'Convert scanned PDF to searchable, selectable text using Gemini 1.5 Flash AI. (Requires Gemini API Key)',
      category: 'optimize',
      iconColor: '#22c55e',
      iconPath: <ScanText24Filled />
    },
    // Convert To PDF
    {
      id: 'jpg-to-pdf',
      name: 'JPG to PDF',
      description: 'Convert JPG images to PDF in seconds. Easily adjust orientation and margins.',
      category: 'convert_to',
      iconColor: '#eab308',
      iconPath: <Image24Filled />
    },
    {
      id: 'word-to-pdf',
      name: 'Word to PDF',
      description: 'Make DOC and DOCX files easy to read by converting them to PDF.',
      category: 'convert_to',
      iconColor: '#2563eb',
      iconPath: <DocumentText24Filled />
    },
    {
      id: 'powerpoint-to-pdf',
      name: 'PowerPoint to PDF',
      description: 'Make PPT and PPTX slideshows easy to view by converting them to PDF.',
      category: 'convert_to',
      iconColor: '#ea580c',
      iconPath: <SlideText24Filled />
    },
    {
      id: 'excel-to-pdf',
      name: 'Excel to PDF',
      description: 'Make EXCEL spreadsheets easy to read by converting them to PDF.',
      category: 'convert_to',
      iconColor: '#16a34a',
      iconPath: <Table24Filled />
    },
    {
      id: 'html-to-pdf',
      name: 'HTML to PDF',
      description: 'Convert webpages in HTML to PDF. Copy and paste the URL of the page you want.',
      category: 'convert_to',
      iconColor: '#ca8a04',
      iconPath: <Code24Filled />
    },
    // Convert From PDF
    {
      id: 'pdf-to-jpg',
      name: 'PDF to JPG',
      description: 'Convert each PDF page into a JPG or extract all images contained in a PDF.',
      category: 'convert_from',
      iconColor: '#eab308',
      iconPath: <ImageMultiple24Filled />
    },
    {
      id: 'pdf-to-word',
      name: 'PDF to Word',
      description: 'Easily convert your PDF files into easy to edit DOC and DOCX documents.',
      category: 'convert_from',
      iconColor: '#3b82f6',
      iconPath: <DocumentEdit24Filled />
    },
    {
      id: 'pdf-to-powerpoint',
      name: 'PDF to PowerPoint',
      description: 'Turn your PDF files into easy to edit PPT and PPTX slideshows.',
      category: 'convert_from',
      iconColor: '#ea580c',
      iconPath: <SlideLayout24Filled />
    },
    {
      id: 'pdf-to-excel',
      name: 'PDF to Excel',
      description: 'Pull data straight from PDFs into Excel spreadsheets in a few short seconds.',
      category: 'convert_from',
      iconColor: '#16a34a',
      iconPath: <TableSimple24Filled />
    },
    {
      id: 'pdf-to-pdfa',
      name: 'PDF to PDF/A',
      description: 'Transform your PDF to PDF/A, the ISO-standardized version of PDF for long-term archiving.',
      category: 'convert_from',
      iconColor: '#1d4ed8',
      iconPath: <Archive24Filled />
    },
    // Edit PDF
    {
      id: 'rotate',
      name: 'Rotate PDF',
      description: 'Rotate your PDFs the way you need them. You can even rotate multiple PDFs at once!',
      category: 'edit',
      iconColor: '#a855f7',
      iconPath: <ArrowRotateClockwise24Filled />
    },
    {
      id: 'page-numbers',
      name: 'Page Numbers',
      description: 'Add page numbers into PDFs with ease. Choose your positions, dimensions, typography.',
      category: 'edit',
      iconColor: '#a855f7',
      iconPath: <NumberSymbolSquare24Filled />
    },
    {
      id: 'watermark',
      name: 'Watermark',
      description: 'Stamp an image or text over your PDF in seconds. Choose the typography and position.',
      category: 'edit',
      iconColor: '#a855f7',
      iconPath: <Drop24Filled />
    },
    {
      id: 'crop',
      name: 'Crop PDF',
      description: 'Crop margins of PDF documents or select specific areas, then apply changes.',
      category: 'edit',
      iconColor: '#a855f7',
      iconPath: <Crop24Filled />
    },
    {
      id: 'pdf-forms',
      name: 'PDF Forms',
      description: 'Detect form fields automatically, create interactive fillable PDFs, or fill forms.',
      category: 'edit',
      iconColor: '#a855f7',
      iconPath: <Form24Filled />
    },
    // PDF Security
    {
      id: 'unlock',
      name: 'Unlock PDF',
      description: 'Remove PDF password security, giving you the freedom to use your PDFs as you want.',
      category: 'security',
      iconColor: '#1e40af',
      iconPath: <LockOpen24Filled />
    },
    {
      id: 'protect',
      name: 'Protect PDF',
      description: 'Protect PDF files with a password. Encrypt PDF documents to prevent unauthorized access.',
      category: 'security',
      iconColor: '#1e40af',
      iconPath: <LockClosed24Filled />
    },
    {
      id: 'sign',
      name: 'Sign PDF',
      description: 'Sign yourself or request electronic signatures from others.',
      category: 'security',
      iconColor: '#1e40af',
      iconPath: <Signature24Filled />
    },
    {
      id: 'redact',
      name: 'Redact PDF',
      description: 'Redact text and graphics to permanently remove sensitive information from a PDF.',
      category: 'security',
      iconColor: '#1e40af',
      iconPath: <EyeOff24Filled />
    },
    {
      id: 'compare',
      name: 'Compare PDF',
      description: 'Show a side-by-side document comparison and easily spot changes between different versions.',
      category: 'security',
      iconColor: '#1e40af',
      iconPath: <DocumentSplitHint24Filled />
    },
    // PDF Intelligence
    {
      id: 'ai-summarizer',
      name: 'AI Summarizer',
      description: 'Quickly generate concise summaries from articles, paragraphs, and essays using AI.',
      category: 'intelligence',
      iconColor: '#6366f1',
      iconPath: <Sparkle24Filled />
    },
    {
      id: 'translate-pdf',
      name: 'Translate PDF',
      description: 'Translate your PDF document into Hindi, Bengali, Spanish, French, and more with AI.',
      category: 'intelligence',
      iconColor: '#0ea5e9',
      iconPath: <Translate24Filled />
    },
    {
      id: 'chat-pdf',
      name: 'Chat with PDF',
      description: 'Ask any question about your PDF and get instant, accurate answers powered by AI.',
      category: 'intelligence',
      iconColor: '#8b5cf6',
      iconPath: <Chat24Filled />
    },
    // New Utilities
    {
      id: 'header-footer',
      name: 'Header & Footer',
      description: 'Add custom page headers and footers with optional page numbering to every page.',
      category: 'edit',
      iconColor: '#0284c7',
      iconPath: <DocumentHeader24Filled />
    },
    {
      id: 'grayscale-pdf',
      name: 'Grayscale PDF',
      description: 'Convert color PDFs into crisp, print-ready Black & White / Grayscale documents.',
      category: 'optimize',
      iconColor: '#475569',
      iconPath: <DarkTheme24Filled />
    },
    {
      id: 'resize-pdf',
      name: 'Resize to A4',
      description: 'Standardize mixed-size PDF pages cleanly onto uniform A4 or Letter page sizes.',
      category: 'edit',
      iconColor: '#0d9488',
      iconPath: <FullScreenMaximize24Filled />
    }
  ];

  // Persist active category tab across refreshes
  useEffect(() => {
    sessionStorage.setItem('omnipdf-active-tab', activeTab);
  }, [activeTab]);

  // Sync selectedTool, showLandingPage, and processedResult with URL hash
  useEffect(() => {
    if (selectedTool) {
      const targetHash = processedResult ? `${selectedTool.id}-success` : selectedTool.id;
      if (window.location.hash !== `#${targetHash}`) {
        window.location.hash = targetHash;
      }
    } else if (!showLandingPage) {
      if (window.location.hash !== '#workspace') {
        window.location.hash = 'workspace';
      }
    } else {
      if (window.location.hash !== '') {
        window.history.pushState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [selectedTool, processedResult, showLandingPage]);

  useEffect(() => {
    const syncFromHash = (isInitialMount: boolean) => {
      const currentHash = window.location.hash.replace('#', '');
      if (!currentHash || currentHash === 'home') {
        setShowLandingPage(true);
        setSelectedTool(null);
        setProcessedResult(null);
      } else if (currentHash === 'workspace') {
        setShowLandingPage(false);
        setSelectedTool(null);
        setProcessedResult(null);
      } else {
        const isSuccess = currentHash.endsWith('-success');
        const toolId = isSuccess ? currentHash.slice(0, -8) : currentHash;
        const matched = tools.find(t => t.id === toolId);

        if (matched) {
          setShowLandingPage(false);
          setSelectedTool(matched);
          // Only on initial page load/refresh: strip -success and show pre-work screen.
          // Do NOT clear processedResult when navigating to #<tool>-success after processing.
          if (isInitialMount && isSuccess) {
            window.history.replaceState(null, '', `#${matched.id}`);
            setProcessedResult(null);
          } else if (!isSuccess) {
            setProcessedResult(null);
          }
        } else {
          setShowLandingPage(true);
          setSelectedTool(null);
          setProcessedResult(null);
        }
      }
    };

    syncFromHash(true);
    const onHashChange = () => syncFromHash(false);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Clear output preview modal and scroll smoothly to top when result appears
  useEffect(() => {
    if (!processedResult) {
      setOutputPreviewModal(null);
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [processedResult]);

  const savedScrollYRef = useRef<number>(0);
  const prevSelectedToolRef = useRef<typeof selectedTool>(null);

  // Track scroll position while browsing Workspace / Landing Page
  useEffect(() => {
    if (selectedTool) return;
    const onScroll = () => {
      savedScrollYRef.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [selectedTool]);

  // Auto-close any open dropdown, manage scroll (top on tool open, restore on exit), and warm up backend
  useEffect(() => {
    setOpenDropdown(null);
    const wasInTool = prevSelectedToolRef.current !== null;
    prevSelectedToolRef.current = selectedTool;

    if (selectedTool) {
      window.scrollTo(0, 0);
      if (selectedTool.id !== 'compress') {
        OmniPdfApi.checkBackendStatus(selectedTool.id).catch(() => {});
      }
    } else if (wasInTool) {
      requestAnimationFrame(() => {
        window.scrollTo(0, savedScrollYRef.current);
      });
    } else {
      savedScrollYRef.current = 0;
      window.scrollTo(0, 0);
    }
  }, [selectedTool, showLandingPage]);

  const filteredTools = tools.filter(tool => {
    if (activeTab === 'All') return true;
    if (activeTab === 'Workflows') return tool.category === 'workflow';
    if (activeTab === 'Organize PDF') return tool.category === 'organize';
    if (activeTab === 'Optimize PDF') return tool.category === 'optimize';
    if (activeTab === 'Convert to PDF') return tool.category === 'convert_to';
    if (activeTab === 'Convert from PDF') return tool.category === 'convert_from';
    if (activeTab === 'Edit PDF') return tool.category === 'edit';
    if (activeTab === 'PDF Security') return tool.category === 'security';
    if (activeTab === 'PDF Intelligence') return tool.category === 'intelligence';
    return true;
  });

  const handleProcessTool = async (files: File[], options: Record<string, any>) => {
    if (!selectedTool) return;

    // Tools that are shown in UI but require external binaries — handle gracefully
    const NOT_IMPLEMENTED_TOOLS: string[] = [];

    if (NOT_IMPLEMENTED_TOOLS.includes(selectedTool.id)) {
      showToast('warning', 'Coming Soon', `"${selectedTool.name}" requires an external server component not yet installed.`);
      throw new Error('Tool not yet implemented on this server.');
    }

    try {

      // Helper: base64 → Blob URL
      const base64ToBlobUrl = (base64: string, mimeType = 'application/pdf'): string => {
        const byteCharacters = atob(base64);
        const byteArray = new Uint8Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteArray[i] = byteCharacters.charCodeAt(i);
        }
        const blob = new Blob([byteArray], { type: mimeType });
        return URL.createObjectURL(blob);
      };

      // Helper: build a download filename (appends suffix before extension)
      const makeFileName = (originalName: string, suffix: string): string => {
        const dotIndex = originalName.lastIndexOf('.');
        const base = dotIndex !== -1 ? originalName.substring(0, dotIndex) : originalName;
        const ext = dotIndex !== -1 ? originalName.substring(dotIndex) : '.pdf';
        return `${base}${suffix}${ext}`;
      };

      // Helper: build a converted filename (replaces extension entirely, for format conversions)
      const makeConvertedFileName = (originalName: string, newExt: string): string => {
        const dotIndex = originalName.lastIndexOf('.');
        const base = dotIndex !== -1 ? originalName.substring(0, dotIndex) : originalName;
        return `${base}${newExt}`;
      };

      // Silent backend wake-up & availability check for server-processed tools
      if (selectedTool.id !== 'compress') {
        const wakeHintTimer = setTimeout(() => {
          setServerWaitState({ mode: 'waking', activeJobs: 0 });
        }, 2000);

        let status = await OmniPdfApi.checkBackendStatus(selectedTool.id);
        clearTimeout(wakeHintTimer);

        if (status.waking || status.busy) {
          setServerWaitState({
            mode: status.waking ? 'waking' : 'queue',
            activeJobs: status.activeJobs,
          });
          const deadline = Date.now() + 75000;
          while ((status.waking || status.busy) && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            status = await OmniPdfApi.checkBackendStatus(selectedTool.id);
            if (status.waking || status.busy) {
              setServerWaitState({
                mode: status.waking ? 'waking' : 'queue',
                activeJobs: status.activeJobs,
              });
            }
          }
          setServerWaitState({ mode: 'none', activeJobs: 0 });
        } else {
          setServerWaitState({ mode: 'none', activeJobs: 0 });
        }
      }

      // ── MERGE ────────────────────────────────────────────────────────────────
      if (selectedTool.id === 'merge') {
        if (files.length < 2) {
          showToast('warning', 'Two Files Required', 'Please upload at least two PDF files to merge.');
          throw new Error('At least two PDF files are required for merging.');
        }
        const result = await OmniPdfApi.mergePdfs('', files);
        if (result.fileData) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files.map(f => f.name).join(', '),
            downloadUrl: base64ToBlobUrl(result.fileData),
            successMessage: result.message || 'Your PDF files have been merged successfully!',
            actionText: 'Download Merged PDF',
            fileNameToDownload: result.fileName || `merged_${Date.now()}.pdf`,
          });
        }
      }

      // ── SPLIT ────────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'split') {
        const result = await OmniPdfApi.runPdfTool('split', '', files[0], {
          splitMode: options.splitMode || 'all',
          pageRanges: options.pageRanges || '',
        });
        if (result.files && result.files.length > 0) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            files: result.files.map(f => ({ fileName: f.fileName, downloadUrl: base64ToBlobUrl(f.fileData) })),
            successMessage: result.message || 'Your PDF has been split successfully!',
            actionText: 'Download Split PDFs',
          });
        }
      }

      // ── COMPRESS ─────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'compress') {
        const compressedList: { fileName: string; downloadUrl: string }[] = [];
        let totalOriginal = 0;
        let totalCompressed = 0;

        // Compress up to 3 PDFs concurrently in browser memory while preserving order
        const BATCH_SIZE = 3;
        for (let i = 0; i < files.length; i += BATCH_SIZE) {
          const chunk = files.slice(i, i + BATCH_SIZE);
          const chunkResults = await Promise.all(
            chunk.map(async (file) => {
              const perFileTargetKb =
                options.compressMode === 'exact'
                  ? options.targetSize ?? 200
                  : Math.max(10, Math.round((file.size * ((options.compressionPercent ?? 50) / 100)) / 1024));
              const perFileUnit = options.compressMode === 'exact' ? (options.targetUnit || 'KB') : 'KB';
              const result = await compressPdfInBrowser(
                file,
                perFileTargetKb,
                perFileUnit
              );
              const blob = new Blob([result.bytes as any], { type: 'application/pdf' });
              return {
                fileName: makeFileName(file.name, '_compressed'),
                downloadUrl: URL.createObjectURL(blob),
                originalSize: result.originalSize,
                compressedSize: result.compressedSize,
              };
            })
          );

          for (const item of chunkResults) {
            compressedList.push({
              fileName: item.fileName,
              downloadUrl: item.downloadUrl,
            });
            totalOriginal += item.originalSize;
            totalCompressed += item.compressedSize;
          }
        }

        const reductionPct = (((totalOriginal - totalCompressed) / totalOriginal) * 100).toFixed(1);

        if (compressedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: compressedList[0].downloadUrl,
            successMessage: `PDF compressed successfully! Reduced from ${(totalOriginal / 1024).toFixed(1)} KB → ${(totalCompressed / 1024).toFixed(1)} KB (${reductionPct}% reduction).`,
            actionText: 'Download Compressed PDF',
            fileNameToDownload: compressedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: compressedList,
            successMessage: `Successfully compressed ${files.length} PDFs! Total reduction: ${(totalOriginal / 1024).toFixed(1)} KB → ${(totalCompressed / 1024).toFixed(1)} KB (${reductionPct}% reduction).`,
            actionText: 'Download Compressed PDFs',
          });
        }
      }

      // ── PROTECT ──────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'protect') {
        const protectedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('protect', '', file, {
            password: options.password || '',
          });
          if (result.fileData) {
            protectedList.push({
              fileName: makeFileName(file.name, '_protected'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (protectedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: protectedList[0].downloadUrl,
            successMessage: 'PDF protected with security stamp successfully!',
            actionText: 'Download Protected PDF',
            fileNameToDownload: protectedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: protectedList,
            successMessage: `Successfully protected ${files.length} PDFs with security stamp!`,
            actionText: 'Download Protected PDFs',
          });
        }
      }

      // ── ROTATE ───────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'rotate') {
        const rotatedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('rotate', '', file, {
            angle: options.angle || '90',
            pages: options.pages || 'all',
          });
          if (result.fileData) {
            rotatedList.push({
              fileName: makeFileName(file.name, '_rotated'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (rotatedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: rotatedList[0].downloadUrl,
            successMessage: 'PDF pages rotated successfully!',
            actionText: 'Download Rotated PDF',
            fileNameToDownload: rotatedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: rotatedList,
            successMessage: `Successfully rotated pages of ${files.length} PDFs!`,
            actionText: 'Download Rotated PDFs',
          });
        }
      }

      // ── WATERMARK ─────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'watermark') {
        const watermarkedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('watermark', '', file, {
            watermarkText: options.watermarkText || 'OmniPDF',
            opacity: options.opacity || '0.15',
            fontSize: options.watermarkFontSize || '40',
            position: options.position || 'center',
          });
          if (result.fileData) {
            watermarkedList.push({
              fileName: makeFileName(file.name, '_watermarked'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (watermarkedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: watermarkedList[0].downloadUrl,
            successMessage: 'Watermark applied successfully!',
            actionText: 'Download Watermarked PDF',
            fileNameToDownload: watermarkedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: watermarkedList,
            successMessage: `Successfully watermarked ${files.length} PDFs!`,
            actionText: 'Download Watermarked PDFs',
          });
        }
      }

      // ── REMOVE PAGES ─────────────────────────────────────────────────────────
      else if (selectedTool.id === 'remove-pages') {
        const processedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('remove-pages', '', file, {
            pageNumbers: options.pageNumbers || '',
          });
          if (result.fileData) {
            processedList.push({
              fileName: makeFileName(file.name, '_pages_removed'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: processedList[0].downloadUrl,
            successMessage: 'Pages removed successfully!',
            actionText: 'Download PDF',
            fileNameToDownload: processedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: processedList,
            successMessage: `Successfully removed pages from ${files.length} PDFs!`,
            actionText: 'Download PDFs',
          });
        }
      }

      // ── EXTRACT PAGES ────────────────────────────────────────────────────────
      else if (selectedTool.id === 'extract-pages') {
        const processedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('extract-pages', '', file, {
            pageRanges: options.pageRanges || '',
          });
          if (result.fileData) {
            processedList.push({
              fileName: makeFileName(file.name, '_extracted'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: processedList[0].downloadUrl,
            successMessage: 'Pages extracted successfully!',
            actionText: 'Download Extracted PDF',
            fileNameToDownload: processedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: processedList,
            successMessage: `Successfully extracted pages from ${files.length} PDFs!`,
            actionText: 'Download Extracted PDFs',
          });
        }
      }

      // ── ORGANIZE PDF ─────────────────────────────────────────────────────────
      else if (selectedTool.id === 'organize-pdf') {
        const result = await OmniPdfApi.runPdfTool('organize-pdf', '', files[0], {
          pageOrder: options.pageOrder || '',
        });
        if (result.fileData) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: base64ToBlobUrl(result.fileData),
            successMessage: result.message || 'PDF pages reorganized successfully!',
            actionText: 'Download Organized PDF',
            fileNameToDownload: makeFileName(files[0].name, '_organized'),
          });
        }
      }

      // ── PAGE NUMBERS ─────────────────────────────────────────────────────────
      else if (selectedTool.id === 'page-numbers') {
        const processedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('page-numbers', '', file, {
            position: options.position || 'bottom-center',
            startNumber: options.startNumber || '1',
            prefix: options.prefix || '',
            fontSize: options.pgNumFontSize || '10',
          });
          if (result.fileData) {
            processedList.push({
              fileName: makeFileName(file.name, '_numbered'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: processedList[0].downloadUrl,
            successMessage: 'Page numbers added successfully!',
            actionText: 'Download PDF with Page Numbers',
            fileNameToDownload: processedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: processedList,
            successMessage: `Successfully added page numbers to ${files.length} PDFs!`,
            actionText: 'Download Numbered PDFs',
          });
        }
      }

      // ── REPAIR ───────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'repair') {
        const processedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('repair', '', file);
          if (result.fileData) {
            processedList.push({
              fileName: makeFileName(file.name, '_repaired'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: processedList[0].downloadUrl,
            successMessage: 'PDF repaired successfully!',
            actionText: 'Download Repaired PDF',
            fileNameToDownload: processedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: processedList,
            successMessage: `Successfully repaired ${files.length} PDFs!`,
            actionText: 'Download Repaired PDFs',
          });
        }
      }

      // ── UNLOCK ───────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'unlock') {
        const processedList: { fileName: string; downloadUrl: string }[] = [];
        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('unlock', '', file, {
            password: options.password || '',
          });
          if (result.fileData) {
            processedList.push({
              fileName: makeFileName(file.name, '_unlocked'),
              downloadUrl: base64ToBlobUrl(result.fileData),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: processedList[0].downloadUrl,
            successMessage: 'PDF unlocked successfully!',
            actionText: 'Download Unlocked PDF',
            fileNameToDownload: processedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: processedList,
            successMessage: `Successfully unlocked ${files.length} PDFs!`,
            actionText: 'Download Unlocked PDFs',
          });
        }
      }

      // ── JPG TO PDF ───────────────────────────────────────────────────────────
      else if (selectedTool.id === 'jpg-to-pdf') {
        const result = await OmniPdfApi.mergeImages('', files);
        if (result.fileData) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files.map(f => f.name).join(', '),
            downloadUrl: base64ToBlobUrl(result.fileData),
            successMessage: result.message || 'Images converted to PDF!',
            actionText: 'Download PDF',
            fileNameToDownload: result.fileName || `images_to_pdf_${Date.now()}.pdf`,
          });
        }
      }

      // ── SCAN TO PDF ───────────────────────────────────────────────────────────
      else if (selectedTool.id === 'scan-to-pdf') {
        const result = await OmniPdfApi.mergeImages('', files);
        if (result.fileData) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files.map(f => f.name).join(', '),
            downloadUrl: base64ToBlobUrl(result.fileData),
            successMessage: result.message || 'Scanned pages compiled to PDF successfully!',
            actionText: 'Download Scanned PDF',
            fileNameToDownload: result.fileName || `scanned_${Date.now()}.pdf`,
          });
        }
      }

      // ── PDF TO JPG ───────────────────────────────────────────────────────────
      else if (selectedTool.id === 'pdf-to-jpg') {
        const processedList: { fileName: string; downloadUrl: string }[] = [];
        const base64ToZipBlobUrl = (base64: string): string => {
          const byteCharacters = atob(base64);
          const byteArray = new Uint8Array(byteCharacters.length);
          for (let i = 0; i < byteCharacters.length; i++) {
            byteArray[i] = byteCharacters.charCodeAt(i);
          }
          const blob = new Blob([byteArray], { type: 'application/zip' });
          return URL.createObjectURL(blob);
        };

        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool('pdf-to-jpg', '', file);
          if (result.fileData) {
            processedList.push({
              fileName: result.fileName || `${file.name.replace(/\.[^/.]+$/, '')}_images.zip`,
              downloadUrl: base64ToZipBlobUrl(result.fileData),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            downloadUrl: processedList[0].downloadUrl,
            successMessage: 'PDF pages converted to JPEG successfully!',
            actionText: 'Download ZIP Archive',
            fileNameToDownload: processedList[0].fileName,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            files: processedList,
            successMessage: `Successfully converted pages of ${files.length} PDFs to JPEG archives!`,
            actionText: 'Download ZIP Archives',
          });
        }
      }

      // ── AI SUMMARIZER ─────────────────────────────────────────────────────────
      else if (selectedTool.id === 'ai-summarizer') {
        const processedList: { fileName: string; downloadUrl?: string }[] = [];
        const summaries: string[] = [];

        for (const file of files) {
          const result = await OmniPdfApi.summarizePdf('', file, options.geminiKey, options.summaryFormat, options.geminiModel);
          summaries.push(`--- SUMMARY FOR ${file.name} ---\n${result.summary || ''}`);
          processedList.push({
            fileName: result.fileName || `summary_${file.name}.pdf`,
            downloadUrl: result.fileData ? base64ToBlobUrl(result.fileData) : undefined,
          });
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            summary: summaries[0].replace(/--- SUMMARY FOR .* ---\n/, ''),
            downloadUrl: processedList[0].downloadUrl,
            fileNameToDownload: processedList[0].fileName,
            successMessage: 'Your PDF has been summarized with Gemini AI!',
            actionText: 'Download Summary PDF',
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            summary: summaries.join('\n\n'),
            files: processedList as { fileName: string; downloadUrl: string }[],
            successMessage: `Successfully summarized ${files.length} PDFs with Gemini AI!`,
            actionText: 'Download Summary PDFs',
          });
        }
      }

      // ── OCR PDF ──────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'ocr') {
        const processedList: { fileName: string; downloadUrl?: string }[] = [];
        const summaries: string[] = [];

        for (const file of files) {
          const result = await OmniPdfApi.ocrPdf('', file, options.geminiKey, options.geminiModel);
          summaries.push(`--- OCR TEXT FOR ${file.name} ---\n${result.summary || ''}`);
          processedList.push({
            fileName: result.fileName || `ocr_${file.name}`,
            downloadUrl: result.fileData ? base64ToBlobUrl(result.fileData) : undefined,
          });
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0].name,
            summary: summaries[0].replace(/--- OCR TEXT FOR .* ---\n/, ''),
            downloadUrl: processedList[0].downloadUrl,
            fileNameToDownload: processedList[0].fileName,
            successMessage: 'Your PDF has been OCR-processed with Gemini AI!',
            actionText: 'Download OCR PDF',
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} PDFs`,
            summary: summaries.join('\n\n'),
            files: processedList as { fileName: string; downloadUrl: string }[],
            successMessage: `Successfully OCR-processed ${files.length} PDFs with Gemini AI!`,
            actionText: 'Download OCR PDFs',
          });
        }
      }

      // ── COMPARE ──────────────────────────────────────────────────────────────
      else if (selectedTool.id === 'compare') {
        if (files.length < 2) {
          showToast('warning', 'Two Files Required', 'Please upload exactly two PDF files to compare.');
          throw new Error('Two files are required for comparison.');
        }
        const result = await OmniPdfApi.comparePdfs('', files[0], files[1]);
        setProcessedResult({
          toolName: selectedTool.name,
          fileName: 'Comparison Report',
          downloadUrl: result.fileData ? base64ToBlobUrl(result.fileData) : undefined,
          fileNameToDownload: result.fileName || 'comparison_report.pdf',
          successMessage: 'Your PDF comparison report has been generated successfully!',
          actionText: 'Download Comparison Report',
        });
      }

      // ── CHAT WITH PDF ────────────────────────────────────────────────────────
      else if (selectedTool.id === 'chat-pdf') {
        const result = await OmniPdfApi.runPdfTool('chat-pdf', '', files[0], options);
        setProcessedResult({
          toolName: selectedTool.name,
          fileName: files[0].name,
          summary: result.summary || 'No answer generated.',
          successMessage: 'AI answered your question based on the PDF!',
          actionText: 'Ask Another Question',
        });
      }

      // ── GENERIC PYTHON RUNNER TOOLS ──────────────────────────────────────────
      else if (['word-to-pdf', 'powerpoint-to-pdf', 'excel-to-pdf', 'html-to-pdf', 'pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-excel', 'pdf-to-pdfa', 'crop', 'pdf-forms', 'sign', 'redact', 'header-footer', 'grayscale-pdf', 'resize-pdf', 'translate-pdf'].includes(selectedTool.id)) {
        const endpoint = selectedTool.id;

        // Map clean output suffixes and mime types
        const suffixMap: Record<string, { suffix: string, mime: string, action: string, msg: string }> = {
          'word-to-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download PDF', msg: 'Document converted to PDF successfully!' },
          'powerpoint-to-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download PDF', msg: 'Presentation converted to PDF successfully!' },
          'excel-to-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download PDF', msg: 'Spreadsheet converted to PDF successfully!' },
          'html-to-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download PDF', msg: 'HTML/URL converted to PDF successfully!' },
          'pdf-to-word': { suffix: '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', action: 'Download Word Doc', msg: 'PDF converted to Word successfully!' },
          'pdf-to-powerpoint': { suffix: '.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', action: 'Download PowerPoint', msg: 'PDF converted to PowerPoint successfully!' },
          'pdf-to-excel': { suffix: '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', action: 'Download Excel Workbook', msg: 'PDF converted to Excel successfully!' },
          'pdf-to-pdfa': { suffix: '.pdf', mime: 'application/pdf', action: 'Download PDF/A', msg: 'PDF converted to PDF/A archive successfully!' },
          'crop': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Cropped PDF', msg: 'PDF margins cropped successfully!' },
          'pdf-forms': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Flattened PDF', msg: 'Interactive PDF form fields flattened successfully!' },
          'sign': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Signed PDF', msg: 'PDF signed successfully!' },
          'redact': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Redacted PDF', msg: 'Selected text has been permanently redacted!' },
          'header-footer': { suffix: '.pdf', mime: 'application/pdf', action: 'Download PDF', msg: 'Header & Footer added to PDF successfully!' },
          'grayscale-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Grayscale PDF', msg: 'PDF converted to Black & White / Grayscale successfully!' },
          'resize-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Resized PDF', msg: 'PDF pages resized cleanly!' },
          'translate-pdf': { suffix: '.pdf', mime: 'application/pdf', action: 'Download Translated PDF', msg: 'PDF translated successfully!' },
        };

        const config = suffixMap[selectedTool.id];
        const processedList: { fileName: string; downloadUrl: string }[] = [];

        if (endpoint === 'html-to-pdf' && files.length === 0 && options.url) {
          const result = await OmniPdfApi.runPdfTool('html-to-pdf', '', null, options);
          if (result.fileData) {
            processedList.push({
              fileName: result.fileName || 'webpage.pdf',
              downloadUrl: base64ToBlobUrl(result.fileData, config.mime),
            });
          }
        }

        for (const file of files) {
          const result = await OmniPdfApi.runPdfTool(endpoint, '', file, options);
          if (result.fileData) {
            // For format-conversion tools, replace the extension entirely (e.g. report.docx → report.pdf)
            // For in-place tools (crop, sign, redact…), keep original extension and add suffix
            const isFormatConversion = ['word-to-pdf', 'powerpoint-to-pdf', 'excel-to-pdf', 'html-to-pdf',
              'pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-excel', 'pdf-to-pdfa'].includes(endpoint);
            const outputFileName = result.fileName ||
              (isFormatConversion
                ? makeConvertedFileName(file.name, config.suffix)
                : makeFileName(file.name, `_processed${config.suffix}`));
            processedList.push({
              fileName: outputFileName,
              downloadUrl: base64ToBlobUrl(result.fileData, config.mime),
            });
          }
        }

        if (processedList.length === 1) {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: files[0]?.name || options.url || 'webpage.html',
            downloadUrl: processedList[0].downloadUrl,
            fileNameToDownload: processedList[0].fileName,
            successMessage: config.msg,
            actionText: config.action,
          });
        } else {
          setProcessedResult({
            toolName: selectedTool.name,
            fileName: `${files.length} Files`,
            files: processedList,
            successMessage: `Successfully processed ${files.length} files!`,
            actionText: `Download Processed Files`,
          });
        }
      }

      // ── FALLBACK ─────────────────────────────────────────────────────────────
      else {
        showToast('warning', 'Coming Soon', `"${selectedTool.name}" is not yet supported. Stay tuned!`);
        throw new Error(`No handler for tool: ${selectedTool.id}`);
      }

    } catch (err: any) {
      const msg = err.message || String(err);
      // Don't show a second toast if we already showed one (re-throw from above)
      if (!msg.includes('not yet implemented') && !msg.includes('No handler') && !msg.includes('Two files')) {
        showToast('error', 'Operation Failed', msg);
      }
      throw err;
    }
  };

  const renderSuccessBigPreview = (url: string, fileName: string) => {
    const dotIndex = fileName.lastIndexOf('.');
    const ext = dotIndex !== -1 ? fileName.substring(dotIndex + 1).toLowerCase() : '';

    if (ext === 'pdf') {
      return (
        <iframe
          src={`${url}#toolbar=0`}
          title="Output PDF Preview"
          className="large-pdf-preview"
        />
      );
    } else if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
      return (
        <img
          src={url}
          alt="Output Image Preview"
          className="large-image-preview"
        />
      );
    } else {
      const fileColor = '#64748b';
      return (
        <div className="large-placeholder-preview">
          <div className="large-file-badge" style={{ backgroundColor: fileColor }}>
            {ext.toUpperCase()}
          </div>
          <p className="large-file-name">{fileName}</p>
          <p className="large-file-meta">
            Preview not supported for this file type.
          </p>
        </div>
      );
    }
  };

  if (showLandingPage) {
    return (
      <div className="landing-page-container">
        {/* Navigation Bar */}
        <nav className="landing-nav">
          <div className="landing-nav-logo-wrapper" onClick={() => setShowLandingPage(true)}>
            <img src="/logo.png" alt="OmniPDF" className="logo-svg" width="32" height="32" style={{ borderRadius: '8px' }} />
            <span className="logo-text">Omni<span>PDF</span></span>
          </div>

          <ul className="landing-nav-links">
            <li className="landing-nav-text-item">
              <a
                href="#features"
                className="landing-nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('features-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                Features
              </a>
            </li>
            <li className="landing-nav-text-item">
              <a
                href="#how-it-works"
                className="landing-nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('steps-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                How It Works
              </a>
            </li>
            <li className="landing-nav-text-item">
              <a
                href="#faq"
                className="landing-nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('faq-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                FAQ
              </a>
            </li>
            <li className="landing-nav-text-item">
              <a
                href="#privacy"
                className="landing-nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  setShowPrivacyModal(true);
                }}
              >
                Privacy Policy
              </a>
            </li>
            <li className="landing-nav-text-item">
              <a
                href="https://github.com/Rupam852"
                target="_blank"
                rel="noopener noreferrer"
                className="fluent-icon-link"
                aria-label="GitHub Profile"
                title="GitHub Profile"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
                </svg>
              </a>
            </li>
            <li className="landing-nav-text-item">
              <button
                type="button"
                className="fluent-theme-toggle"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>{theme === 'dark' ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}</span>
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>
            </li>
          </ul>

          <button
            className="landing-mobile-menu-btn"
            onClick={() => setIsLandingMobileMenuOpen(!isLandingMobileMenuOpen)}
            aria-label="Toggle Landing Navigation"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>
        </nav>

        {/* Mobile Navigation Drawer */}
        {isLandingMobileMenuOpen && (
          <div className="landing-mobile-menu-overlay" onClick={() => setIsLandingMobileMenuOpen(false)}></div>
        )}
        <div className={`landing-mobile-menu-drawer ${isLandingMobileMenuOpen ? 'open' : ''}`}>
          <button className="landing-drawer-close" onClick={() => setIsLandingMobileMenuOpen(false)}>✕</button>
          <ul className="landing-drawer-links">
            <li>
              <a
                href="#features"
                onClick={(e) => {
                  e.preventDefault();
                  setIsLandingMobileMenuOpen(false);
                  document.getElementById('features-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                Features
              </a>
            </li>
            <li>
              <a
                href="#how-it-works"
                onClick={(e) => {
                  e.preventDefault();
                  setIsLandingMobileMenuOpen(false);
                  document.getElementById('steps-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                How It Works
              </a>
            </li>
            <li>
              <a
                href="#faq"
                onClick={(e) => {
                  e.preventDefault();
                  setIsLandingMobileMenuOpen(false);
                  document.getElementById('faq-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                FAQ
              </a>
            </li>
            <li>
              <a
                href="#privacy"
                onClick={(e) => {
                  e.preventDefault();
                  setIsLandingMobileMenuOpen(false);
                  setShowPrivacyModal(true);
                }}
              >
                Privacy Policy
              </a>
            </li>
          </ul>
        </div>

        {/* Hero Section */}
        <main className="landing-hero">
          <h1 className="landing-title animate-fade-in delay-1">
            Modular PDF Sandbox. <span>100% Confidential.</span>
          </h1>
          <p className="landing-subtitle animate-fade-in delay-2">
            Merge, compress, convert, organize, encrypt, and run Gemini AI summarization on your documents locally inside browser memory. Your files never touch a cloud database.
          </p>

          <div className="landing-actions animate-fade-in delay-3">
            <button
              className="shine-btn shine-btn-primary"
              onClick={() => setShowLandingPage(false)}
            >
              Launch Web Workspace
            </button>
            <a
              href="https://neo-files-transfer.pages.dev/download/fa1ff58a1e36"
              className="shine-btn shine-btn-secondary"
            >
              Download Android APK
            </a>
          </div>


        </main>

        {/* Security & Features Spotlight */}
        <section id="features-section" className="landing-features">
          <div className="landing-feature-card">
            <div className="landing-feature-icon" style={{ backgroundColor: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </div>
            <h3 className="landing-feature-title">Absolute File Privacy</h3>
            <p className="landing-feature-desc">All primary operations run inside your browser cache. Documents never touch cloud databases or remote servers unless explicitly required for AI.</p>
          </div>
          <div className="landing-feature-card">
            <div className="landing-feature-icon" style={{ backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
            </div>
            <h3 className="landing-feature-title">High Speed Local Processing</h3>
            <p className="landing-feature-desc">Compress document sizes by up to 90% in seconds without quality compromises, using hardware-accelerated local WebAssembly libraries.</p>
          </div>
          <div className="landing-feature-card">
            <div className="landing-feature-icon" style={{ backgroundColor: 'rgba(139, 92, 246, 0.15)', color: '#8b5cf6' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              </svg>
            </div>
            <h3 className="landing-feature-title">Integrated AI Engines</h3>
            <p className="landing-feature-desc">Transcribe pages via OCR or query deep content hierarchies with semantic summaries using your own local Gemini API developer keys.</p>
          </div>
        </section>

        {/* Dynamic Category Switcher */}
        <section className="landing-directory-section animate-fade-in delay-4">
          <h2 className="landing-section-title">Explore the OmniPDF Suite</h2>
          <p className="landing-section-subtitle">Select any specialized tool to launch directly into the workspace.</p>

          <div className="landing-category-tabs">
            {[
              { id: 'all', label: 'All Tools' },
              { id: 'optimize', label: 'Optimize & Convert' },
              { id: 'organize', label: 'Organize & Edit' },
              { id: 'security', label: 'Security & Access' },
              { id: 'ai', label: 'AI Intelligence' },
            ].map(cat => (
              <button
                key={cat.id}
                className={`landing-tab-btn ${landingCategory === cat.id ? 'active' : ''}`}
                onClick={() => setLandingCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="landing-tool-grid">
            {tools.filter(tool => {
              if (landingCategory === 'all') return true;
              if (landingCategory === 'optimize') {
                return ['compress', 'jpg-to-pdf', 'pdf-to-jpg', 'word-to-pdf', 'powerpoint-to-pdf', 'excel-to-pdf', 'html-to-pdf'].includes(tool.id);
              }
              if (landingCategory === 'organize') {
                return ['merge', 'split', 'rotate', 'organize-pdf', 'remove-pages', 'extract-pages', 'crop', 'watermark', 'page-numbers', 'sign'].includes(tool.id);
              }
              if (landingCategory === 'security') {
                return ['protect', 'unlock', 'redact'].includes(tool.id);
              }
              if (landingCategory === 'ai') {
                return ['ocr', 'ai-summarizer'].includes(tool.id);
              }
              return true;
            }).map((tool) => (
              <div
                key={tool.id}
                className="landing-tool-card"
                onClick={() => {
                  setSelectedTool(tool);
                  setShowLandingPage(false);
                  setProcessedResult(null);
                }}
              >
                <div
                  className="landing-tool-icon-wrapper"
                  style={{ backgroundColor: `${tool.iconColor}15`, color: tool.iconColor }}
                >
                  {tool.iconPath}
                </div>
                <h3 className="landing-tool-card-title">{tool.name}</h3>
                <p className="landing-tool-card-desc">{tool.description}</p>
                <div className="landing-tool-card-footer">
                  <span>Launch Tool</span>
                  <span>→</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works Stepper */}
        <section id="steps-section" className="landing-steps-section">
          <h2 className="landing-section-title">Streamlined PDF Workflow</h2>
          <p className="landing-section-subtitle">Optimize, edit, and export files in three effortless steps.</p>
          <div className="landing-steps animate-fade-in">
            <div className="landing-step-card">
              <div className="landing-step-num">1</div>
              <h4 className="landing-step-title">Select Any Tool</h4>
              <p className="landing-step-desc">Pick from our premium sandbox for merging, compressing, organizing, encrypting, or AI summary analysis.</p>
            </div>
            <div className="landing-step-card">
              <div className="landing-step-num">2</div>
              <h4 className="landing-step-title">Local Workspace</h4>
              <p className="landing-step-desc">Upload files into our secure interface. All heavy processing happens quickly and locally in your browser memory.</p>
            </div>
            <div className="landing-step-card">
              <div className="landing-step-num">3</div>
              <h4 className="landing-step-title">Secure Download</h4>
              <p className="landing-step-desc">Download your output instantly. Files are never stored or tracked, keeping your documents 100% confidential.</p>
            </div>
          </div>
        </section>

        {/* Mobile Promo Card */}
        <section className="landing-mobile-promo">
          <div className="mobile-promo-card">
            <div className="mobile-promo-info" style={{ alignItems: 'center', textAlign: 'center', width: '100%' }}>
              <span className="promo-badge">NEW RELEASE</span>
              <h3 className="promo-title">OmniPDF Mobile Client is Here</h3>
              <p className="promo-desc" style={{ maxWidth: '600px' }}>Take the entire PDF modular workspace with you on your Android device. Offline validations, password check protection, and compression on the go.</p>
              <a
                href="https://neo-files-transfer.pages.dev/download/fa1ff58a1e36"
                className="shine-btn shine-btn-primary"
                style={{ alignSelf: 'center', marginTop: '12px' }}
              >
                Download Optimized APK
              </a>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq-section" className="landing-faq-section">
          <h2 className="landing-section-title">Frequently Asked Questions</h2>
          <p className="landing-section-subtitle">Common queries regarding OmniPDF's architecture and security.</p>

          <div className="faq-accordion-container">
            {[
              {
                q: "Are my files safe? How are they processed?",
                a: "Absolutely. OmniPDF processes all standard operations (merging, splitting, compressing, watermarking, rotating, etc.) directly inside your browser's local memory. Your files are never uploaded to any remote server, ensuring total confidentiality."
              },
              {
                q: "Do I need to pay or register an account?",
                a: "No. All features of the OmniPDF suite are 100% free, require no registration, signups, or subscription plans, and contain no hidden limits."
              },
              {
                q: "How does the AI Summarizer and OCR work?",
                a: "AI operations securely connect to the Google Gemini API directly from your browser. We require you to supply your own API key which remains locally cached in your browser. No middleman servers track your requests."
              },
              {
                q: "Can I use OmniPDF offline?",
                a: "Yes. Once the website is loaded, all standard processing tools (like merge, split, compress, and rotate) can be used completely offline without an active internet connection."
              }
            ].map((faq, index) => {
              const isOpen = openFaqIndex === index;
              return (
                <div key={index} className={`faq-item ${isOpen ? 'open' : ''}`}>
                  <button
                    className="faq-question-btn"
                    onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                  >
                    <span>{faq.q}</span>
                    <span className="faq-arrow">{isOpen ? '−' : '+'}</span>
                  </button>
                  <div className="faq-answer">
                    <p>{faq.a}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <footer className="landing-footer">
          <div className="landing-footer-grid">
            <div className="footer-col-brand">
              <span className="logo-text">Omni<span>PDF</span></span>
              <p>The privacy-first PDF utility hub for developers and professionals.</p>
            </div>
            <div className="footer-col-links">
              <h4>Legal</h4>
              <div className="footer-legal-links">
                <button
                  type="button"
                  className="footer-legal-btn"
                  onClick={() => setShowPrivacyModal(true)}
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  className="footer-legal-btn"
                  onClick={() => setShowTermsModal(true)}
                >
                  Terms &amp; Conditions
                </button>
              </div>
            </div>
            <div className="footer-col-links">
              <h4>Support Contact</h4>
              <p>Email: <a href="mailto:rupambairagya08@gmail.com">rupambairagya08@gmail.com</a></p>
            </div>
          </div>
          <div className="footer-bottom">
            <p>&copy; {new Date().getFullYear()} OmniPDF. Engineered for productivity.</p>
          </div>
        </footer>

        {showPrivacyModal && (
          <div className="privacy-modal-overlay" onClick={() => setShowPrivacyModal(false)}>
            <div className="privacy-modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="privacy-modal-header">
                <h3>OmniPDF Privacy Policy</h3>
                <button className="close-modal-btn" onClick={() => setShowPrivacyModal(false)}>&times;</button>
              </div>
              <div className="privacy-modal-body">
                <p><strong>Last Updated: June 2026</strong></p>
                <p>At OmniPDF, privacy is our top priority. We believe that your documents should remain entirely yours. Here is how we ensure your data safety:</p>

                <h4>1. Direct Browser Processing</h4>
                <p>Tools like PDF Compression, watermarking, and minor rendering are processed directly in your local web browser using webassembly/javascript. Your files never touch a server.</p>

                <h4>2. Encrypted Server Pipelines</h4>
                <p>For operations requiring cloud helpers (e.g. OCR and AI summarization), your files are uploaded via highly secure SSL/TLS channels, processed in isolated temporary memory, and instantly deleted from disk upon operation success.</p>

                <h4>3. Zero Retention & Tracking</h4>
                <p>We do not store, keep, track, or share your documents under any circumstances. Once you close your browser tab or complete download, the file cache is purged.</p>

                <h4>4. Android App Safety</h4>
                <p>The OmniPDF Android application processes operations locally or via the exact same secure server pipelines without requiring intrusive permissions (like contacts or location details).</p>
              </div>
              <div className="privacy-modal-footer">
                <button className="shine-btn shine-btn-primary" style={{ padding: '10px 24px', fontSize: '14px' }} onClick={() => setShowPrivacyModal(false)}>I Understand</button>
              </div>
            </div>
          </div>
        )}

        {showTermsModal && (
          <div className="privacy-modal-overlay" onClick={() => setShowTermsModal(false)}>
            <div className="privacy-modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="privacy-modal-header">
                <h3>OmniPDF Terms &amp; Conditions</h3>
                <button className="close-modal-btn" onClick={() => setShowTermsModal(false)} aria-label="Close Terms">&times;</button>
              </div>
              <div className="privacy-modal-body">
                <p><strong>Last Updated: December 2026</strong></p>
                <p>By accessing or using OmniPDF, you agree to the following terms:</p>

                <h4>1. Acceptable Use</h4>
                <p>OmniPDF provides free PDF utilities for lawful personal, educational, and professional use. You are solely responsible for the documents you process and must hold the rights to edit or convert them.</p>

                <h4>2. Local &amp; Temporary Processing</h4>
                <p>Most tools execute directly in your browser. For server-assisted tools (such as Office conversions, OCR, or AI Summarization), files are processed transiently and automatically purged without retention.</p>

                <h4>3. AI &amp; Third-Party Keys</h4>
                <p>When using AI features with your own Google Gemini API key, usage is governed by Google&apos;s API terms and quotas. OmniPDF does not store or transmit your API key to third parties.</p>

                <h4>4. Disclaimer</h4>
                <p>OmniPDF is provided &ldquo;as is&rdquo; without warranties of any kind. Always keep a backup of important original documents before processing.</p>
              </div>
              <div className="privacy-modal-footer">
                <button className="shine-btn shine-btn-primary" style={{ padding: '10px 24px', fontSize: '14px' }} onClick={() => setShowTermsModal(false)}>I Agree</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app-wrapper">
      {/* Navigation Bar */}
      {selectedTool ? (
        <header className="app-header dashboard-header">
          <div className="header-left">
            <a
              href="#"
              onClick={(e) => { e.preventDefault(); setShowLandingPage(true); setSelectedTool(null); setProcessedResult(null); }}
              className="logo-link"
            >
              <div className="landing-nav-logo-wrapper">
                <img src="/logo.png" alt="OmniPDF" className="logo-svg" width="28" height="28" style={{ borderRadius: '7px' }} />
                <span className="logo-text">Omni<span>PDF</span></span>
              </div>
            </a>
            <span className="header-breadcrumb-separator">/</span>
            <span className="header-active-tool">
              {selectedTool.name}
            </span>
          </div>

          <div className="header-actions">
            <div
              className="custom-switch-dropdown-wrapper"
              onMouseLeave={() => setIsSwitchDropdownOpen(false)}
            >
              <button
                className="custom-switch-trigger"
                onClick={() => setIsSwitchDropdownOpen(!isSwitchDropdownOpen)}
              >
                <span>{selectedTool.name}</span>
                <span className={`custom-switch-arrow ${isSwitchDropdownOpen ? 'open' : ''}`}>▼</span>
              </button>

              {isSwitchDropdownOpen && (
                <>
                  <div className="custom-switch-overlay" onClick={() => setIsSwitchDropdownOpen(false)} />
                  <div className="custom-switch-options-list">
                    {tools.map(t => (
                      <div
                        key={t.id}
                        className={`custom-switch-option-item ${t.id === selectedTool.id ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedTool(t);
                          setProcessedResult(null);
                          setIsSwitchDropdownOpen(false);
                        }}
                      >
                        {t.name}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              onClick={() => { setSelectedTool(null); setProcessedResult(null); }}
              className="header-back-btn"
            >
              Tools Dashboard
            </button>
            <a
              href="https://github.com/Rupam852"
              target="_blank"
              rel="noopener noreferrer"
              className="fluent-icon-link"
              aria-label="GitHub Profile"
              title="GitHub Profile"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
              </svg>
            </a>
            <button
              type="button"
              className="fluent-theme-toggle"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>{theme === 'dark' ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}</span>
            </button>
          </div>
        </header>
      ) : (
        <header className="app-header">
          <a
            href="#"
            onClick={(e) => { e.preventDefault(); setShowLandingPage(true); setSelectedTool(null); setActiveTab('All'); setProcessedResult(null); }}
            className="logo"
          >
            <img src="/logo.png" alt="OmniPDF" className="logo-svg" width="28" height="28" style={{ borderRadius: '7px' }} />
            <span className="logo-title">Omni<span className="logo-accent">PDF</span></span>
          </a>
          <ul className="nav-links">
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setShowLandingPage(true); setSelectedTool(null); setProcessedResult(null); }}
                className="nav-link"
              >
                HOME
              </a>
            </li>
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(tools.find(t => t.id === 'merge') || null); setProcessedResult(null); }}
                className="nav-link nav-tool-link"
              >
                MERGE PDF
              </a>
            </li>
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(tools.find(t => t.id === 'split') || null); setProcessedResult(null); }}
                className="nav-link nav-tool-link"
              >
                SPLIT PDF
              </a>
            </li>
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(tools.find(t => t.id === 'compress') || null); setProcessedResult(null); }}
                className="nav-link nav-tool-link"
              >
                COMPRESS PDF
              </a>
            </li>

            {/* CONVERT PDF Dropdown */}
            <li
              className="nav-item-dropdown normal-dropdown-container"
              onMouseEnter={() => setOpenDropdown('convert')}
              onMouseLeave={() => setOpenDropdown(null)}
            >
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(null); setActiveTab('Convert to PDF'); setProcessedResult(null); }}
                className="nav-link"
              >
                CONVERT PDF <span className={`dropdown-indicator ${openDropdown === 'convert' ? 'open' : ''}`}>▼</span>
              </a>

              <div className={`normal-dropdown ${openDropdown === 'convert' ? 'dropdown-open' : ''}`}>
                <div className="normal-dropdown-grid">
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Convert to PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'convert_to').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); closeDropdowns(); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Convert from PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'convert_from').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); closeDropdowns(); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </li>

            {/* ALL PDF TOOLS Megamenu */}
            <li
              className="nav-item-dropdown mega-dropdown-container"
              onMouseEnter={() => setOpenDropdown('alltools')}
              onMouseLeave={() => setOpenDropdown(null)}
            >
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(null); setActiveTab('All'); setProcessedResult(null); }}
                className="nav-link"
              >
                ALL PDF TOOLS <span className={`dropdown-indicator ${openDropdown === 'alltools' ? 'open' : ''}`}>▼</span>
              </a>

              <div className={`mega-dropdown ${openDropdown === 'alltools' ? 'dropdown-open' : ''}`}>
                <div className="mega-dropdown-grid">
                  {/* Organize Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Organize PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'organize').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Optimize Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Optimize PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'optimize').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Convert To Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Convert to PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'convert_to').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Convert From Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Convert from PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'convert_from').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Edit Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">Edit PDF</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'edit').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Security Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">PDF Security</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'security').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Intelligence Column */}
                  <div className="dropdown-col">
                    <div className="dropdown-col-title">PDF Intelligence</div>
                    <ul className="dropdown-links-list">
                      {tools.filter(t => t.category === 'intelligence').map(tool => (
                        <li key={tool.id}>
                          <a
                            href="#"
                            onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setShowLandingPage(false); }}
                            className="dropdown-item-link"
                          >
                            <span className="dropdown-icon" style={{ color: tool.iconColor }}>
                              {tool.iconPath}
                            </span>
                            {tool.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </li>

            {/* DOWNLOAD APP Link */}
            <li>
              <a
                href="https://neo-files-transfer.pages.dev/download/fa1ff58a1e36"
                className="nav-link android-download-link"
                style={{ color: '#10b981', fontWeight: 'bold' }}
              >
                DOWNLOAD APP
              </a>
            </li>
            <li>
              <a
                href="https://github.com/Rupam852"
                target="_blank"
                rel="noopener noreferrer"
                className="fluent-icon-link"
                aria-label="GitHub Profile"
                title="GitHub Profile"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
                </svg>
              </a>
            </li>
            <li>
              <button
                type="button"
                className="fluent-theme-toggle"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>{theme === 'dark' ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}</span>
              </button>
            </li>
          </ul>

          {/* Mobile Toggle Button */}
          <button
            className="mobile-menu-toggle"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle Navigation"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>
        </header>
      )}

      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div className="mobile-menu-overlay" onClick={() => setIsMobileMenuOpen(false)}></div>
      )}

      {/* Mobile Menu Drawer */}
      <div className={`mobile-menu-drawer ${isMobileMenuOpen ? 'open' : ''}`}>
        <div className="mobile-drawer-header">
          <span className="mobile-drawer-title">Menu</span>
          <button className="mobile-menu-close" onClick={() => setIsMobileMenuOpen(false)}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div className="mobile-drawer-content">
          <ul className="mobile-nav-links">
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setShowLandingPage(true); setSelectedTool(null); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                className="mobile-nav-link"
              >
                HOME
              </a>
            </li>
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(tools.find(t => t.id === 'merge') || null); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                className="mobile-nav-link"
              >
                MERGE PDF
              </a>
            </li>
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(tools.find(t => t.id === 'split') || null); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                className="mobile-nav-link"
              >
                SPLIT PDF
              </a>
            </li>
            <li>
              <a
                href="#"
                onClick={(e) => { e.preventDefault(); setSelectedTool(tools.find(t => t.id === 'compress') || null); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                className="mobile-nav-link"
              >
                COMPRESS PDF
              </a>
            </li>

            <li className="mobile-nav-divider"></li>

            {/* CONVERT PDF SECTION */}
            <li className="mobile-nav-section">
              <div className="mobile-nav-section-title">CONVERT TO PDF</div>
              <ul className="mobile-sublinks">
                {tools.filter(t => t.category === 'convert_to').map(tool => (
                  <li key={tool.id}>
                    <a
                      href="#"
                      onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                      className="mobile-sublink-item"
                    >
                      <span className="mobile-sublink-icon" style={{ color: tool.iconColor }}>{tool.iconPath}</span>
                      {tool.name}
                    </a>
                  </li>
                ))}
              </ul>
            </li>

            <li className="mobile-nav-section">
              <div className="mobile-nav-section-title">CONVERT FROM PDF</div>
              <ul className="mobile-sublinks">
                {tools.filter(t => t.category === 'convert_from').map(tool => (
                  <li key={tool.id}>
                    <a
                      href="#"
                      onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                      className="mobile-sublink-item"
                    >
                      <span className="mobile-sublink-icon" style={{ color: tool.iconColor }}>{tool.iconPath}</span>
                      {tool.name}
                    </a>
                  </li>
                ))}
              </ul>
            </li>

            <li className="mobile-nav-divider"></li>

            {/* ALL OTHER TOOLS */}
            <li className="mobile-nav-section">
              <div className="mobile-nav-section-title">ORGANIZE & EDIT</div>
              <ul className="mobile-sublinks">
                {tools.filter(t => ['organize', 'edit'].includes(t.category) && t.id !== 'merge' && t.id !== 'split').map(tool => (
                  <li key={tool.id}>
                    <a
                      href="#"
                      onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                      className="mobile-sublink-item"
                    >
                      <span className="mobile-sublink-icon" style={{ color: tool.iconColor }}>{tool.iconPath}</span>
                      {tool.name}
                    </a>
                  </li>
                ))}
              </ul>
            </li>

            <li className="mobile-nav-section">
              <div className="mobile-nav-section-title">SECURITY & AI</div>
              <ul className="mobile-sublinks">
                {tools.filter(t => ['security', 'intelligence', 'optimize'].includes(t.category) && t.id !== 'compress').map(tool => (
                  <li key={tool.id}>
                    <a
                      href="#"
                      onClick={(e) => { e.preventDefault(); setSelectedTool(tool); setProcessedResult(null); setIsMobileMenuOpen(false); }}
                      className="mobile-sublink-item"
                    >
                      <span className="mobile-sublink-icon" style={{ color: tool.iconColor }}>{tool.iconPath}</span>
                      {tool.name}
                    </a>
                  </li>
                ))}
              </ul>
            </li>

            <li className="mobile-nav-divider"></li>

            <li>
              <a
                href="https://neo-files-transfer.pages.dev/download/fa1ff58a1e36"
                className="mobile-nav-link android-download-link"
                style={{ color: '#10b981', fontWeight: 'bold', display: 'inline-block', textAlign: 'center', width: '100%', padding: '12px' }}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                DOWNLOAD APP
              </a>
            </li>
          </ul>
        </div>
      </div>

      {/* Main Container */}
      <main className="app-main">
        {processedResult ? (
          <div className="success-layout-vertical">
            <div className="success-container">
              <div className="success-icon-wrapper">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              </div>

              <h2 className="success-title">{processedResult.toolName} Done!</h2>
              <p className="success-subtitle">
                {processedResult.successMessage}
              </p>
              <p style={{ color: '#64748b', fontSize: '13px', marginBottom: '24px' }}>
                File Name: <em>{processedResult.fileName}</em>
              </p>

              {processedResult.files && processedResult.files.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '30px' }}>
                  {processedResult.files.length > 1 && (
                    <button
                      onClick={async () => {
                        try {
                          const zip = new JSZip();
                          for (const f of processedResult.files || []) {
                            if (!f.downloadUrl) continue;
                            const res = await fetch(f.downloadUrl);
                            const blob = await res.blob();
                            zip.file(f.fileName, blob);
                          }
                          const zipBlob = await zip.generateAsync({ type: 'blob' });
                          const zipUrl = URL.createObjectURL(zipBlob);
                          const link = document.createElement('a');
                          link.href = zipUrl;
                          link.download = `OmniPDF_${selectedTool?.id || 'files'}_${Date.now()}.zip`;
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                          setTimeout(() => URL.revokeObjectURL(zipUrl), 10000);
                          showToast('success', 'ZIP Ready', `Downloaded ${processedResult.files?.length} files as ZIP.`);
                        } catch (err) {
                          showToast('error', 'ZIP Failed', 'Could not create ZIP archive.');
                        }
                      }}
                      className="download-btn"
                      style={{
                        background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                        boxShadow: '0 4px 14px rgba(16, 185, 129, 0.4)',
                        marginBottom: '16px'
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                        <FolderZip20Regular />
                        <span>Download All as ZIP ({processedResult.files.length})</span>
                      </span>
                    </button>
                  )}
                  {processedResult.files.map((f, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        const link = document.createElement('a');
                        link.href = f.downloadUrl || '#';
                        link.download = f.fileName;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                      }}
                      className="download-btn"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <ArrowDownload20Regular />
                        <span>Download: {f.fileName}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  {processedResult.summary && (
                    <div className="success-summary-container">
                      <h4 className="summary-box-title">AI Summary Results</h4>
                      <div className="summary-box-content">
                        {processedResult.summary.split('\n').map((line, i) => (
                          <p key={i} style={{ margin: '0 0 10px 0', lineHeight: 1.6 }}>{line}</p>
                        ))}
                      </div>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(processedResult.summary || '');
                          showToast('success', 'Copied!', 'Summary copied to clipboard.');
                        }}
                        className="copy-summary-btn"
                      >
                        Copy Summary
                      </button>
                    </div>
                  )}

                  {processedResult.downloadUrl && selectedTool?.id !== 'unlock' && selectedTool?.id !== 'protect' && (
                    <button
                      type="button"
                      onClick={() =>
                        setOutputPreviewModal({
                          url: processedResult.downloadUrl!,
                          fileName: processedResult.fileNameToDownload || processedResult.fileName,
                        })
                      }
                      className="preview-output-btn"
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                        <Eye20Regular />
                        <span>Preview Output</span>
                      </span>
                    </button>
                  )}

                  {processedResult.downloadUrl && (
                    <button
                      onClick={() => {
                        const link = document.createElement('a');
                        link.href = processedResult.downloadUrl || '#';
                        link.download = processedResult.fileNameToDownload || `processed_${processedResult.fileName}`;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                      }}
                      className="download-btn"
                    >
                      {processedResult.actionText}
                    </button>
                  )}
                </>
              )}

              <div className="success-actions">
                <button
                  onClick={() => setProcessedResult(null)}
                  className="action-btn-secondary"
                >
                  Process Another File
                </button>
                <button
                  onClick={() => { setProcessedResult(null); setSelectedTool(null); }}
                  className="action-btn-primary"
                >
                  Go to Dashboard
                </button>
              </div>
            </div>
          </div>
        ) : selectedTool ? (
          <div>
            <button onClick={() => { setSelectedTool(null); setProcessedResult(null); }} className="back-btn">
              &larr; Back to Tools Grid
            </button>
            <FileUploadZone
              key={selectedTool.id}
              toolName={selectedTool.name}
              toolId={selectedTool.id}
              allowMultiple={selectedTool.id !== 'split' && selectedTool.id !== 'organize-pdf'}
              isIntelligence={
                selectedTool.category === 'intelligence' ||
                ['ocr', 'pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-excel', 'translate-pdf', 'chat-pdf'].includes(selectedTool.id)
              }
              acceptedMimeTypes={
                selectedTool.id === 'jpg-to-pdf' || selectedTool.id === 'scan-to-pdf'
                  ? ['image/jpeg', 'image/jpg', 'image/png']
                  : selectedTool.id === 'word-to-pdf'
                    ? ['application/vnd.openxmlformats-officedocument.wordprocessingml.document']
                    : selectedTool.id === 'powerpoint-to-pdf'
                      ? ['application/vnd.openxmlformats-officedocument.presentationml.presentation']
                      : selectedTool.id === 'excel-to-pdf'
                        ? ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
                        : selectedTool.id === 'html-to-pdf'
                          ? ['text/html']
                          : ['application/pdf']
              }
              onProcess={handleProcessTool}
            />
          </div>
        ) : (
          <div>
            {/* Hero Banner */}
            <section className="hero-section">
              <h1 className="hero-title">Every tool you need to work with PDFs in one place</h1>
              <p className="hero-subtitle">
                Every tool you need to use PDFs, at your fingertips. All are 100% FREE and easy to use! Merge,
                split, compress, convert, rotate, unlock and watermark PDFs with just a few clicks.
              </p>
            </section>

            {/* Filter Tabs */}
            <div className="tabs-container">
              {tabs.map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`tab-btn ${activeTab === tab ? 'active' : ''}`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Grid Area */}
            <div className="tool-grid">
              {filteredTools.length === 0 ? (
                <div className="empty-grid">
                  <p>No tools configured in this category yet. Check back soon!</p>
                </div>
              ) : (
                filteredTools.map((tool) => (
                  <div
                    key={tool.id}
                    onClick={() => setSelectedTool(tool)}
                    className="tool-card"
                  >
                    <div
                      className="icon-wrapper"
                      style={{ backgroundColor: `${tool.iconColor}22`, color: tool.iconColor }}
                    >
                      {tool.iconPath}
                    </div>
                    <h3 className="card-title">{tool.name}</h3>
                    <p className="card-desc">{tool.description}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="app-footer">
        &copy; {new Date().getFullYear()} OmniPDF. Decoupled Cloud Architecture Blueprint.
      </footer>

      {/* ─── Output Preview Popup Modal ─── */}
      {outputPreviewModal && (
        <div className="privacy-modal-overlay" onClick={() => setOutputPreviewModal(null)}>
          <div className="privacy-modal-content output-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="privacy-modal-header">
              <h3>Preview: {outputPreviewModal.fileName}</h3>
              <button
                type="button"
                className="close-modal-btn"
                onClick={() => setOutputPreviewModal(null)}
                aria-label="Close Preview"
              >
                &times;
              </button>
            </div>
            <div className="output-preview-body">
              {renderSuccessBigPreview(outputPreviewModal.url, outputPreviewModal.fileName)}
            </div>
          </div>
        </div>
      )}

      {/* ─── Smooth Server Wake-up / Queue Modal ─── */}
      {serverWaitState.mode !== 'none' && (
        <div className="queue-modal-overlay" role="status" aria-live="polite">
          <div className="queue-modal-card">
            <div className="queue-spinner" aria-hidden="true" />
            <h3 className="queue-title">
              {serverWaitState.mode === 'waking' ? 'Please wait, starting server...' : "You're in queue"}
            </h3>
            <p className="queue-subtitle">
              {serverWaitState.mode === 'waking'
                ? 'Waking up the server from sleep mode. Your file will start processing automatically.'
                : `Other documents are currently being processed (${serverWaitState.activeJobs} active). Your file will start automatically as soon as a slot is free.`}
            </p>
          </div>
        </div>
      )}

      {/* ─── Toast Notification Container ─── */}
      <div className="toast-container">
        {toasts.map(toast => (
          <div
            key={toast.id}
            className={`toast toast-${toast.type}${toast.exiting ? ' toast-exit' : ''}`}
          >
            <div className="toast-icon">{toastIcons[toast.type]}</div>
            <div className="toast-body">
              <div className="toast-title">{toast.title || toastTitles[toast.type]}</div>
              {toast.message && <div className="toast-message">{toast.message}</div>}
            </div>
            <button className="toast-close" onClick={() => dismissToast(toast.id)}>✕</button>
            <div className="toast-progress" />
          </div>
        ))}
      </div>
    </div>
  );
}
