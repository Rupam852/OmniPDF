const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const HEAVY_API_BASE_URL = import.meta.env.VITE_HEAVY_API_URL || API_BASE_URL;

const HEAVY_TOOLS = new Set([
  'word-to-pdf',
  'pdf-to-word',
  'excel-to-pdf',
  'powerpoint-to-pdf',
  'pdf-to-excel',
  'pdf-to-powerpoint',
  'pdf-to-jpg',
  'pdf-to-pdfa',
  'grayscale-pdf',
  'ocr',
  'compare',
]);

/**
 * Helper to generate request headers with optional auth token
 */
async function getHeaders(token?: string, isMultipart = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (!isMultipart) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function parseJsonSafe(response: Response, fallbackMsg: string): Promise<any> {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    if (!response.ok) {
      throw new Error(`${fallbackMsg} (HTTP ${response.status})`);
    }
    throw new Error(fallbackMsg);
  }
}

export interface ApiKeyStatus {
  isConfigured: boolean;
  updatedAt?: string;
  keyMasked?: string;
}

export interface ToolResult {
  success: boolean;
  message?: string;
  downloadUrl?: string;
  downloadUrls?: string[];
  summary?: string;
  fileName?: string;
  fileData?: string; // Base64 representation of processed PDF
  files?: { fileName: string; fileData: string; downloadUrl?: string; }[]; // Array of split parts
}

export interface BackendQueueStatus {
  status: string;
  busy: boolean;
  waking: boolean;
  activeJobs: number;
  maxConcurrent: number;
}

export const OmniPdfApi = {
  /**
   * Returns the appropriate backend base URL for a tool (lightweight -> Render, heavy -> InstaBox).
   */
  getBaseUrl(toolId?: string): string {
    return toolId && HEAVY_TOOLS.has(toolId) ? HEAVY_API_BASE_URL : API_BASE_URL;
  },

  /**
   * Silently check if the target backend for a tool is awake and has a free slot.
   * Returns waking: true if the server is sleeping / cold-starting (timeout, 502, 503, 429).
   */
  async checkBackendStatus(toolId?: string): Promise<BackendQueueStatus> {
    const baseUrl = this.getBaseUrl(toolId);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const response = await fetch(`${baseUrl}/status`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!response.ok) {
        const isWaking = [429, 502, 503, 504].includes(response.status);
        return { status: isWaking ? 'waking' : 'unknown', busy: false, waking: isWaking, activeJobs: 0, maxConcurrent: 2 };
      }
      const data = await response.json();
      return {
        status: data.status || 'healthy',
        busy: Boolean(data.busy),
        waking: false,
        activeJobs: Number(data.activeJobs || 0),
        maxConcurrent: Number(data.maxConcurrent || 2),
      };
    } catch {
      return { status: 'waking', busy: false, waking: true, activeJobs: 0, maxConcurrent: 2 };
    }
  },

  /**
   * Execute PDF Merge operation (handles multiple file uploads)
   */
  async mergePdfs(token: string, files: File[], onProgress?: (percent: number) => void): Promise<ToolResult> {
    const headers = await getHeaders(token, true);
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));

    const response = await fetch(`${API_BASE_URL}/tools/merge`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await parseJsonSafe(response, 'Merge operation failed');
    if (!response.ok) {
      throw new Error(data.message || 'Merge operation failed');
    }
    return data;
  },

  /**
   * Convert JPG/PNG images to PDF
   */
  async mergeImages(token: string, files: File[]): Promise<ToolResult> {
    const headers = await getHeaders(token, true);
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));

    const response = await fetch(`${API_BASE_URL}/tools/jpg-to-pdf`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await parseJsonSafe(response, 'Image conversion failed');
    if (!response.ok) {
      throw new Error(data.message || 'Image conversion failed');
    }
    return data;
  },

  /**
   * Execute AI Summarize operation
   */
  async summarizePdf(token: string, file: File, geminiKey?: string, summaryFormat?: string, geminiModel?: string): Promise<ToolResult> {
    const headers = await getHeaders(token, true);
    if (geminiKey) {
      headers['x-gemini-key'] = geminiKey;
    }
    if (geminiModel) {
      headers['x-gemini-model'] = geminiModel;
    }
    const formData = new FormData();
    formData.append('file', file);
    if (summaryFormat) {
      formData.append('summaryFormat', summaryFormat);
    }
    if (geminiModel) {
      formData.append('geminiModel', geminiModel);
    }

    const response = await fetch(`${API_BASE_URL}/tools/ai-summarizer`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await parseJsonSafe(response, 'AI Summarizer failed. Make sure you set your Gemini Key.');
    if (!response.ok) {
      throw new Error(data.message || 'AI Summarizer failed. Make sure you set your Gemini Key.');
    }
    return data;
  },

  /**
   * Execute OCR PDF operation
   */
  async ocrPdf(token: string, file: File, geminiKey?: string, geminiModel?: string): Promise<ToolResult> {
    const headers = await getHeaders(token, true);
    if (geminiKey) {
      headers['x-gemini-key'] = geminiKey;
    }
    if (geminiModel) {
      headers['x-gemini-model'] = geminiModel;
    }
    const formData = new FormData();
    formData.append('file', file);
    if (geminiModel) {
      formData.append('geminiModel', geminiModel);
    }

    const response = await fetch(`${this.getBaseUrl('ocr')}/tools/ocr`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await parseJsonSafe(response, 'OCR PDF failed. Make sure you set your Gemini Key.');
    if (!response.ok) {
      throw new Error(data.message || 'OCR PDF failed. Make sure you set your Gemini Key.');
    }
    return data;
  },

  /**
   * Execute a generic PDF tool on the backend
   */
  async runPdfTool(
    endpoint: string,
    token: string,
    file: File | null,
    options: Record<string, any> = {}
  ): Promise<ToolResult> {
    const headers = await getHeaders(token, true);
    if (options.geminiKey) {
      headers['x-gemini-key'] = options.geminiKey;
    }
    if (options.geminiModel) {
      headers['x-gemini-model'] = options.geminiModel;
    }
    const formData = new FormData();
    if (file) {
      formData.append('file', file);
    }

    Object.keys(options).forEach((key) => {
      if (options[key] !== undefined) {
        formData.append(key, options[key]);
      }
    });

    const response = await fetch(`${this.getBaseUrl(endpoint)}/tools/${endpoint}`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await parseJsonSafe(response, `${endpoint} operation failed`);
    if (!response.ok) {
      throw new Error(data.message || `${endpoint} operation failed`);
    }
    return data;
  },

  /**
   * Compare two PDF documents
   */
  async comparePdfs(
    token: string,
    file1: File,
    file2: File
  ): Promise<ToolResult> {
    const headers = await getHeaders(token, true);
    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);

    const response = await fetch(`${this.getBaseUrl('compare')}/tools/compare`, {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await parseJsonSafe(response, 'PDF Comparison failed');
    if (!response.ok) {
      throw new Error(data.message || 'PDF Comparison failed');
    }
    return data;
  },

  /**
   * Log tool usage database persistence
   */
  async logToolUsage(
    token: string,
    toolName: string,
    status = 'COMPLETED',
    processingTime?: number,
    errorMessage?: string
  ): Promise<{ success: boolean; logId: string }> {
    const headers = await getHeaders(token);
    const response = await fetch(`${API_BASE_URL}/tools/log`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ toolName, status, processingTime, errorMessage }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to log tool usage');
    }
    return data;
  },
};
