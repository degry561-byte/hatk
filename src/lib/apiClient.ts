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

export function getApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  const trimmedConfigured = typeof configured === 'string' ? configured.trim() : '';

  if (Capacitor.isNativePlatform()) {
    if (trimmedConfigured) {
      return validateRemoteUrl(trimmedConfigured);
    }
    const windowOrigin =
      typeof window !== 'undefined' ? window.location.origin : '';
    if (windowOrigin && !windowOrigin.startsWith('capacitor://')) {
      try {
        const parsedOrigin = new URL(windowOrigin);
        if (
          (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
          !isLocalhostHost(parsedOrigin.hostname)
        ) {
          return parsedOrigin.toString().replace(/\/+$/, '');
        }
      } catch {
        // Fall through to configuration error
      }
    }
    throw new ApiConfigError(
      'HATK Android configuration error: VITE_API_BASE_URL is not set. Configure VITE_API_BASE_URL in .env before building the Android app.'
    );
  }

  if (trimmedConfigured) {
    try {
      const parsed = new URL(trimmedConfigured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // Ignore malformed non-URL VITE_API_BASE_URL on web and use same-origin
    }
  }
  return '';
}

export function getApiConfigError(): string | null {
  try {
    getApiBaseUrl();
    return null;
  } catch (err: any) {
    return err?.message || 'API base URL configuration error';
  }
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

  const targetUrl = path.startsWith('http') ? path : `${getApiBaseUrl()}${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const fetchInit: RequestInit = {
    ...options,
    headers,
    ...(method === 'GET' && !options.cache ? { cache: 'no-store' as RequestCache } : {}),
  };

  const maxAttempts = method === 'GET' ? 3 : 1;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }

    let res: Response;
    try {
      res = await fetch(targetUrl, fetchInit);
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error('Network request failed');
      if (attempt < maxAttempts - 1) continue;
      throw lastError;
    }

    if (res.status === 204) {
      return {} as T;
    }

    const rawText = await res.text();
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
