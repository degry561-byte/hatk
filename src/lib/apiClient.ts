import { Capacitor } from '@capacitor/core';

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

function validateRemoteUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ApiConfigError(
      'Invalid VITE_API_BASE_URL configuration: must be a valid http(s) server URL.'
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiConfigError(
      'Invalid VITE_API_BASE_URL configuration: only http:// or https:// is supported.'
    );
  }
  if (isLocalhostHost(parsed.hostname)) {
    throw new ApiConfigError(
      'Invalid Android API configuration: localhost cannot be used on a mobile device to reach a remote HATK server. Set VITE_API_BASE_URL to your deployed server URL.'
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

const DEFAULT_CLOUD_BASE_URL =
  'https://ais-pre-ile3tcad3xkzhi7m4it65r-427412415105.europe-west2.run.app';

export function getApiBaseUrl(): string {
  // 1. User runtime custom override (saved in settings or local storage)
  if (typeof localStorage !== 'undefined') {
    const custom = localStorage.getItem('hatk_custom_api_url');
    if (custom && custom.trim()) {
      try {
        return validateRemoteUrl(custom.trim());
      } catch {
        // invalid custom URL, continue fallback
      }
    }
  }

  // 2. Build-time environment variable (if configured)
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  const trimmedConfigured = typeof configured === 'string' ? configured.trim() : '';

  if (trimmedConfigured) {
    try {
      return validateRemoteUrl(trimmedConfigured);
    } catch {
      // ignore malformed and fall back
    }
  }

  // 3. Native mobile device (Capacitor Android)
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
          !isLocalhostHost(parsedOrigin.hostname)
        ) {
          return parsedOrigin.toString().replace(/\/+$/, '');
        }
      } catch {
        // Fall through to default cloud backend
      }
    }

    // Default to the official cloud backend so the mobile app works immediately without any manual configuration!
    return DEFAULT_CLOUD_BASE_URL;
  }

  // 4. Web browser running same-origin
  return '';
}

export function getCustomApiUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  return localStorage.getItem('hatk_custom_api_url') || '';
}

export function setCustomApiUrl(url: string) {
  if (typeof localStorage === 'undefined') return;
  const trimmed = url.trim();
  if (!trimmed) {
    localStorage.removeItem('hatk_custom_api_url');
    return;
  }
  const validated = validateRemoteUrl(trimmed);
  localStorage.setItem('hatk_custom_api_url', validated);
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
          'تعذر الاتصال بخادم HATK. تأكد من الإنترنت أو من أن رابط الخادم عام ومفتوح بدون بوابة دخول.'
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
        'رابط الخادم يعيد صفحة ويب محمية بدلاً من واجهة API. يرجى نشر الخادم على استضافة عامة وإدخال رابطه في إعدادات الخادم.'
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
