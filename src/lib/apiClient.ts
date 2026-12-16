import { Capacitor } from '@capacitor/core';

export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiConfigError';
  }
}

export const DEFAULT_SERVER_BASE_URL = 'https://hatk-studio.ai.studio';

function isLocalhostHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]'
  );
}

export function isAiStudioPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return /^ais-(dev|pre)-.+\.run\.app$/i.test(host);
}

function validateRemoteUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ApiConfigError(
      'صيغة رابط الخادم غير صحيحة. يجب أن يبدأ بـ https:// أو http://'
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiConfigError(
      'صيغة رابط الخادم غير مدعومة. استخدم https:// أو http://'
    );
  }
  if (isLocalhostHost(parsed.hostname)) {
    throw new ApiConfigError(
      'لا يمكن استخدام localhost على الهاتف. أدخل رابط الخادم العام المنشور عبر HTTPS.'
    );
  }
  if (Capacitor.isNativePlatform() && isAiStudioPreviewHost(parsed.hostname)) {
    throw new ApiConfigError(
      'روابط معاينة AI Studio (ais-pre / ais-dev) محمية ولا تعمل داخل APK.'
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  // Remove any legacy custom override so the app always connects directly to the official server
  if (typeof localStorage !== 'undefined' && localStorage.getItem('hatk_custom_api_url')) {
    localStorage.removeItem('hatk_custom_api_url');
  }

  // 1. Build-time environment variable (if configured)
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  const trimmedConfigured = typeof configured === 'string' ? configured.trim() : '';

  if (trimmedConfigured) {
    try {
      return validateRemoteUrl(trimmedConfigured);
    } catch {
      // Fall back to official server URL
    }
  }

  // 2. Native mobile device (Capacitor Android): direct connection to official server
  if (Capacitor.isNativePlatform()) {
    return DEFAULT_SERVER_BASE_URL;
  }

  // 3. Web browser running same-origin
  return '';
}

export function isStandaloneMobileMode(): boolean {
  return false;
}

export function getApiConfigError(): string | null {
  return null;
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/uploads/') || url.startsWith('/downloads/')) {
    try {
      const base = getApiBaseUrl();
      return base ? `${base}${url}` : url;
    } catch {
      return url;
    }
  }
  return url;
}

export async function uploadApkBinary(
  file: File,
  version: string,
  notes: string
): Promise<any> {
  const token = await getFreshToken();
  const baseUrl = getApiBaseUrl();
  const headers: Record<string, string> = {
    'Content-Type': 'application/vnd.android.package-archive',
    Accept: 'application/json',
    'x-apk-version': version.trim() || '1.0.0',
    'x-apk-notes': encodeURIComponent(notes.trim()),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}/api/admin/apk-upload`, {
    method: 'POST',
    headers,
    body: file,
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    throw new Error(data?.error || `Upload failed (${res.status})`);
  }
  return data;
}

export function getWebSocketUrl(): string {
  const base = getApiBaseUrl();
  if (base) {
    const parsed = new URL(base);
    const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${parsed.host}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

let memoryToken: string | null = null;

export function setMemoryToken(token: string | null) {
  memoryToken = token;
  if (token) {
    localStorage.setItem('hat_session_token', token);
  } else {
    localStorage.removeItem('hat_session_token');
  }
}

export async function getFreshToken(): Promise<string | null> {
  if (memoryToken) return memoryToken;
  const stored = localStorage.getItem('hat_session_token');
  if (stored) {
    memoryToken = stored;
    return stored;
  }
  return null;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getFreshToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const baseUrl = getApiBaseUrl();
  const targetUrl = path.startsWith('http') ? path : `${baseUrl}${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const fetchInit: RequestInit = {
    ...options,
    headers,
    ...(method === 'GET' && !options.cache ? { cache: 'no-store' as RequestCache } : {}),
  };

  const maxAttempts = method === 'GET' ? 2 : 1;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }

    let res: Response;
    try {
      res = await fetch(targetUrl, fetchInit);
    } catch (err: any) {
      const msg = err?.message || '';
      if (Capacitor.isNativePlatform() || /Failed to fetch|NetworkError|Load failed/i.test(msg)) {
        lastError = new Error(
          'تعذر الاتصال بخادم HATK (https://hatk-studio.ai.studio). تأكد من اتصال الإنترنت ومن جاهزية الخادم.'
        );
      } else {
        lastError = err instanceof Error ? err : new Error('Network request failed');
      }
      if (attempt < maxAttempts - 1) continue;
      throw lastError;
    }

    if (res.status === 204) {
      return {} as T;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    const looksLikeHtml = contentType.includes('text/html') || rawText.trim().startsWith('<');

    if (looksLikeHtml) {
      throw new Error(
        'الخادم أعاد صفحة ويب بدلاً من استجابة API.'
      );
    }

    let data: any = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        if (res.ok) {
          lastError = new Error('Unexpected response format from server');
          if (attempt < maxAttempts - 1) continue;
          throw lastError;
        }
      }
    }

    if (!res.ok) {
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    return data as T;
  }

  throw lastError || new Error('Request failed');
}
