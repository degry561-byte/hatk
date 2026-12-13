import { Capacitor } from '@capacitor/core';
import { handleMobileStandaloneRequest } from './mobileStandaloneEngine';

export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiConfigError';
  }
}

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
      'لا يمكن استخدام localhost على الهاتف. أدخل رابط الخادم العام المنشور عبر HTTPS أو استخدم وضع الهاتف المحلي.'
    );
  }
  if (Capacitor.isNativePlatform() && isAiStudioPreviewHost(parsed.hostname)) {
    throw new ApiConfigError(
      'روابط معاينة AI Studio (ais-pre / ais-dev) محمية بملفات تعريف الارتباط ولا تعمل داخل تطبيق APK. استخدم وضع الهاتف المحلي أو انشر الخادم على استضافة عامة.'
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  // 1. User runtime custom override (saved in settings or local storage)
  if (typeof localStorage !== 'undefined') {
    const custom = localStorage.getItem('hatk_custom_api_url');
    if (custom && custom.trim()) {
      try {
        return validateRemoteUrl(custom.trim());
      } catch {
        // Purge broken/sandbox custom URL so the Android app never remains stuck
        localStorage.removeItem('hatk_custom_api_url');
      }
    }
  }

  // 2. Build-time environment variable (only if set to a public HTTPS HATK backend)
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  const trimmedConfigured = typeof configured === 'string' ? configured.trim() : '';

  if (trimmedConfigured) {
    try {
      return validateRemoteUrl(trimmedConfigured);
    } catch {
      // Ignore localhost or private AI Studio sandbox URLs on native builds
    }
  }

  // 3. Native mobile device (Capacitor Android): check if hosted remotely, else run On-Device Standalone Mode
  if (Capacitor.isNativePlatform()) {
    const windowOrigin =
      typeof window !== 'undefined' ? window.location.origin : '';
    if (
      windowOrigin &&
      !windowOrigin.startsWith('capacitor://') &&
      !windowOrigin.startsWith('http://localhost') &&
      !windowOrigin.startsWith('https://localhost')
    ) {
      try {
        const parsedOrigin = new URL(windowOrigin);
        if (
          (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
          !isLocalhostHost(parsedOrigin.hostname) &&
          !isAiStudioPreviewHost(parsedOrigin.hostname)
        ) {
          return parsedOrigin.toString().replace(/\/+$/, '');
        }
      } catch {
        // Fall through to standalone mobile mode
      }
    }

    // Empty string in native mode triggers On-Device Standalone Engine
    return '';
  }

  // 4. Web browser running same-origin
  return '';
}

export function isStandaloneMobileMode(): boolean {
  return Capacitor.isNativePlatform() && !getApiBaseUrl();
}

export function getCustomApiUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  const raw = localStorage.getItem('hatk_custom_api_url') || '';
  if (!raw) return '';
  try {
    return validateRemoteUrl(raw);
  } catch {
    localStorage.removeItem('hatk_custom_api_url');
    return '';
  }
}

export function setCustomApiUrl(url: string) {
  if (typeof localStorage === 'undefined') return;
  const trimmed = url.trim();
  if (!trimmed) {
    localStorage.removeItem('hatk_custom_api_url');
    // Clear remote session token when switching back to local mobile mode
    const curTok = localStorage.getItem('hat_session_token');
    if (curTok && !curTok.startsWith('hatk_local_')) {
      setMemoryToken(null);
    }
    return;
  }
  const validated = validateRemoteUrl(trimmed);
  localStorage.setItem('hatk_custom_api_url', validated);
  // Clear local session token when connecting to a remote server
  const curTok = localStorage.getItem('hat_session_token');
  if (curTok && curTok.startsWith('hatk_local_')) {
    setMemoryToken(null);
  }
}

export function getApiConfigError(): string | null {
  return null;
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/uploads/')) {
    try {
      const base = getApiBaseUrl();
      return base ? `${base}${url}` : url;
    } catch {
      return url;
    }
  }
  return url;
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
  if (isStandaloneMobileMode()) {
    return handleMobileStandaloneRequest<T>(path, options);
  }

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
          'تعذر الاتصال بخادم HATK. تأكد من الإنترنت أو من أن رابط الخادم عام ومفتوح، أو اختر "استخدام وضع الهاتف المحلي".'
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
        'رابط الخادم يعيد صفحة ويب محمية بدلاً من واجهة API. اختر "استخدام وضع الهاتف المحلي" أو أدخل رابط خادم منشور بشكل عام.'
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
