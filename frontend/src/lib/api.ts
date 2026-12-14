import axios, { InternalAxiosRequestConfig } from 'axios';

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/$/, '');

interface RetriableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _accessToken?: string;
}

const refreshClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

let accessToken: string | null = null;
let refreshPromise: Promise<string> | null = null;
let sessionGeneration = 0;

function purgeLegacyToken() {
  if (typeof window !== 'undefined') localStorage.removeItem('accessToken');
}

export function setAccessToken(token: string) {
  sessionGeneration++;
  accessToken = token;
  refreshPromise = null;
  purgeLegacyToken();
  localStorage.removeItem('activeOrganizationId');
}

export function clearAccessToken() {
  sessionGeneration++;
  accessToken = null;
  refreshPromise = null;
  purgeLegacyToken();
  if (typeof window !== 'undefined') localStorage.removeItem('activeOrganizationId');
}

const isPublicAuthRequest = (url = '') =>
  /\/auth\/(login|mfa\/login|register|refresh|forgot-password|reset-password|verify-email|resend-verification)(\/|$|\?)/.test(url);

function requireSignIn() {
  clearAccessToken();
  if (window.location.pathname !== '/login') window.location.assign('/login');
}

function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;
  const generation = sessionGeneration;
  const perform = async () => {
    if (generation !== sessionGeneration) throw new Error('Session changed');
    const { data } = await refreshClient.post('/auth/refresh');
    if (generation !== sessionGeneration) throw new Error('Session changed');
    const token = data?.data?.accessToken;
    if (typeof token !== 'string' || !token) throw new Error('Refresh response did not include an access token');
    accessToken = token;
    return token;
  };
  // Serialize refresh-cookie rotation across same-origin tabs when supported.
  const pending: Promise<string> = (async () => {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return await navigator.locks.request('authforge-refresh', perform);
    }
    return await perform();
  })();
  refreshPromise = pending;
  pending.then(() => {
    if (refreshPromise === pending) refreshPromise = null;
  }, () => {
    if (refreshPromise === pending) refreshPromise = null;
  });
  return pending;
}

api.interceptors.request.use(async (config: RetriableRequestConfig) => {
  if (typeof window === 'undefined') return config;
  purgeLegacyToken();
  if (isPublicAuthRequest(config.url)) return config;
  const generation = sessionGeneration;
  try {
    const token = accessToken || await refreshAccessToken();
    if (generation !== sessionGeneration) throw new Error('Session changed');
    config._accessToken = token;
    config.headers.Authorization = `Bearer ${token}`;
  } catch (error) {
    if (generation === sessionGeneration) requireSignIn();
    throw error;
  }
  const orgId = localStorage.getItem('activeOrganizationId');
  if (orgId) config.headers['X-Organization-Id'] = orgId;
  return config;
});

api.interceptors.response.use(
  response => response,
  async error => {
    const original = error.config as RetriableRequestConfig | undefined;
    if (typeof window === 'undefined' || error.response?.status !== 401 ||
        !original || original._retry || isPublicAuthRequest(original.url)) {
      return Promise.reject(error);
    }
    original._retry = true;
    const generation = sessionGeneration;
    try {
      // Concurrent 401s from the previous token may reuse the replacement.
      if (!accessToken || original._accessToken === accessToken) await refreshAccessToken();
      if (generation !== sessionGeneration) throw new Error('Session changed');
      return api(original);
    } catch (refreshError) {
      if (generation === sessionGeneration) requireSignIn();
      return Promise.reject(refreshError);
    }
  }
);
