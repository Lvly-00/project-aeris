import axios from 'axios';
import {
  getAccessToken,
  setAccessToken,
  clearTokens,
  markSession,
} from '../utils/tokenStorage';

function getApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    return '/api';
  }

  // Electron desktop app: use backend URL from main process (server-url.json)
  if (window.electronAPI?.isDesktop) {
    return `${window.electronAPI.getBackendUrl()}/api`;
  }

  // AI service serving frontend: runtime config injected at startup
  const runtimeConfig = (window as any).__API_BASE_URL__;
  if (runtimeConfig) {
    return runtimeConfig.replace(/\/+$/, '') + '/api';
  }

  // Vercel deployment: always use relative /api (Vercel rewrites proxy to backend)
  // Detect Vercel by checking if we're on a vercel.app domain
  if (window.location.hostname.endsWith('.vercel.app')) {
    return '/api';
  }

  // Local dev / other: use VITE_API_BASE_URL if set and not same-origin
  const viteConfig = import.meta.env.VITE_API_BASE_URL;
  if (viteConfig) {
    const base = viteConfig.replace(/\/+$/, '');
    // If VITE_API_BASE_URL points to this same origin, use relative /api
    try {
      const configOrigin = new URL(base).origin;
      if (configOrigin === window.location.origin) {
        return '/api';
      }
    } catch {
      // Invalid URL, fall through
    }
    // Avoid double /api if base already ends with /api
    if (/\/api$/.test(base)) {
      return base;
    }
    return base + '/api';
  }

  // Default: relative /api (works with Vite proxy, nginx)
  return '/api';
}

const API_BASE_URL = getApiBaseUrl();

/** Public pages must never be hijacked by the expired-session redirect. */
const PUBLIC_AUTH_PATHS = [
  '/forgot-password',
  '/verification-code',
  '/reset-password',
];

function isPublicAuthPath(): boolean {
  const path = window.location.pathname;
  return (
    path.endsWith('/login') ||
    PUBLIC_AUTH_PATHS.some((prefix) => path.startsWith(prefix))
  );
}

/** The refresh token is gone or expired: end the session and say why. */
function redirectToExpiredLogin(): void {
  if (isPublicAuthPath()) return;
  const isPwa = !window.location.pathname.startsWith('/desktop');
  window.location.href = `${isPwa ? '/login' : '/desktop/login'}?expired=1`;
}

/**
 * Refresh the access token using the HttpOnly refresh cookie. Plain axios is
 * intentional: going through `api` here would re-enter the response
 * interceptor and recurse on a failed refresh.
 */
async function refreshAccessToken(): Promise<string> {
  const response = await axios.post(
    '/api/auth/token/refresh/',
    {},
    {
      withCredentials: true,
      // Required by the backend: forces a CORS preflight so a cross-site
      // form cannot rotate the HttpOnly refresh cookie.
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }
  );

  const newAccess = response.data.access;
  setAccessToken(newAccess);
  markSession();
  return newAccess;
}

const api = axios.create({
  baseURL: API_BASE_URL,
  // Send the HttpOnly refresh cookie on every request (cross-origin too).
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    // Never send stale tokens to public auth endpoints — doing so can
    // cause DRF to attempt validation and return 401 even when the view
    // is set to authentication_classes=[].
    const url = (config.url ?? '').toLowerCase();
    const isPublicEndpoint =
      url.includes('/accounts/login/') ||
      url.includes('/accounts/password-reset/') ||
      url.includes('/auth/token/');

    if (!isPublicEndpoint) {
      const token = getAccessToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }

    // Let the browser set the multipart boundary for FormData uploads.
    // The axios default JSON content-type would omit the boundary and make
    // Django reject the file as invalid/corrupted.
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      delete config.headers['Content-Type'];
      if (config.headers.common) delete config.headers.common['Content-Type'];
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,

  async (error) => {
    const originalRequest = error.config;

    const isLoginRequest =
      originalRequest?.url?.includes('/accounts/login/');

    const isRefreshRequest =
      originalRequest?.url?.includes('/auth/token/refresh/');

    /**
     * Login failed:
     *
     * 401 from /accounts/login/ means
     * incorrect email/password.
     *
     * DO NOT refresh.
     * DO NOT redirect.
     *
     * Let LoginPage handle the error.
     */
    if (isLoginRequest) {
      return Promise.reject(error);
    }

    /**
     * Refresh request itself failed.
     * The session is no longer valid — but if the user is on a public
     * page (login / password-reset flow) just drop the tokens and let
     * them continue; do NOT bounce them to login.
     */
    if (error.response?.status === 401 && isRefreshRequest) {
      clearTokens();
      redirectToExpiredLogin();

      return Promise.reject(error);
    }

    /**
     * Normal authenticated request returned 401.
     * Try refreshing the access token via the HttpOnly refresh cookie.
     */
    if (
      error.response?.status === 401 &&
      !originalRequest._retry
    ) {
      originalRequest._retry = true;

      try {
        // Plain axios + credentials sends the cookie without re-entering
        // this interceptor; a failed refresh is handled in the catch below.
        const newAccess = await refreshAccessToken();

        originalRequest.headers.Authorization =
          `Bearer ${newAccess}`;

        return api(originalRequest);
      } catch (refreshError: any) {
        /*
         * Only the server rejecting the refresh token ends a session — that is
         * the 15-day inactivity window lapsing, or a blacklisted token. A
         * network drop or a 5xx must not sign anyone out mid-incident, so it
         * leaves the stored session untouched for the next request to retry.
         */
        if (refreshError?.response?.status !== 401) {
          return Promise.reject(refreshError);
        }

        clearTokens();
        redirectToExpiredLogin();

        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export const authAPI = {
  login: (data: { email: string; password: string; device_id?: string }) =>
    api.post('/accounts/login/', data),
  verify2FALogin: (email: string, code: string, device_id?: string, remember?: boolean, client?: string) =>
    api.post('/accounts/login-verify-2fa/', { email, code, device_id, remember, client }),
  resendLogin2FA: (email: string) =>
    api.post('/accounts/login-resend-2fa/', { email }),
  // Bounded so an unreachable/slow backend cannot leave the sign-out
  // confirmation spinning forever. The refresh cookie is sent automatically
  // by `api` (withCredentials), so the body can be empty.
  logout: () =>
    api.post('/accounts/logout/', {}, { timeout: 5000 }),
  requestPasswordReset: (email: string) =>
    api.post('/accounts/password-reset/', { email }),
  verifyPasswordResetCode: (email: string, code: string) =>
    api.post('/accounts/password-reset/verify/', { email, code }),
  confirmPasswordReset: (email: string, code: string, password: string) =>
    api.post('/accounts/password-reset/confirm/', { email, code, password }),
  verifyPassword: (password: string) =>
    api.post('/accounts/verify-password/', { password }),
  acceptAgreement: () =>
    api.post('/accounts/accept-agreement/'),
  // The refresh token is an HttpOnly cookie. Plain axios keeps this call out
  // of the `api` interceptors; the legacy argument is ignored.
  refresh: (_refresh?: string) =>
    axios.post(
`${API_BASE_URL}/auth/token/refresh/`,
      {},
      {
        withCredentials: true,
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }
    ),
  register: (data: any) =>
    api.post('/accounts/register/', data),
  // Single source for the common-password blocklist lives on the backend.
  getPasswordPolicy: () =>
    api.get('/accounts/password-policy/', { timeout: 3000 }),
  getProfile: () =>
    api.get('/accounts/me/'),
  updateProfile: (data: any) =>
    api.patch('/accounts/me/', data),
  changePassword: (data: { current_password: string; new_password: string; confirm_password: string }) =>
    api.post('/accounts/change-password/', data),
  initiateEmailChange: () =>
    api.post('/accounts/email-change/initiate/'),
  verifyEmailChange: (code: string) =>
    api.post('/accounts/email-change/verify/', { code }),
  confirmEmailChange: (new_email: string, password: string) =>
    api.post('/accounts/email-change/confirm/', { new_email, password }),
  logChiefMode: (entered: boolean) =>
    api.post('/accounts/chief-mode-log/', { entered }),
  send2FACode: () =>
    api.post('/accounts/2fa/send/'),
  verify2FACode: (code: string) =>
    api.post('/accounts/2fa/verify/', { code }),
  confirm2FA: () =>
    api.post('/accounts/2fa/confirm/'),
  getUsers: () =>
    api.get('/accounts/'),
  updateUser: (id: number, data: any) =>
    api.patch(`/accounts/${id}/`, data),
  deleteUser: (id: number) =>
    api.delete(`/accounts/${id}/`),
};

export const camerasAPI = {
  list: (params?: any) => api.get('/cameras/', { params }),
  get: (id: number) => api.get(`/cameras/${id}/`),
  create: (data: any) => api.post('/cameras/', data),
  update: (id: number, data: any) => api.put(`/cameras/${id}/`, data),
  delete: (id: number) => api.delete(`/cameras/${id}/`),
  // One call for the grid's mass delete; the body carries the ids.
  bulkDelete: (ids: number[]) =>
    api.delete('/cameras/bulk-destroy/', { data: { camera_ids: ids } }),
  updateStatus: (id: number, status: string) =>
    api.patch(`/cameras/${id}/status/`, { status }),
  snapshot: (id: number) => api.get(`/cameras/${id}/snapshot/`),
  // Short-lived, camera-scoped ticket for <video>/<img> sources: a media
  // element cannot send an Authorization header, and the account token must
  // never appear in a URL.
  streamTicket: (id: number) => api.post(`/cameras/${id}/stream-ticket/`),
};

export const incidentsAPI = {
  list: (params?: any) => api.get('/incidents/', { params }),
  get: (id: number) => api.get(`/incidents/${id}/`),
  create: (data: FormData | any) => api.post('/incidents/', data),
  update: (id: number, data: any) => api.put(`/incidents/${id}/`, data),
  delete: (id: number) => api.delete(`/incidents/${id}/`),
  deleteAll: () => api.delete('/incidents/delete_all/'),
  statusTransition: (
    id: number,
    status: string,
    extra: { dismiss_reason?: string; dismiss_notes?: string } = {}
  ) => api.patch(`/incidents/${id}/status/`, { status, ...extra }),
  dashboardStats: () => api.get('/incidents/dashboard-stats/'),
  byCamera: () => api.get('/incidents/by-camera/'),

  /**
   * Clear every open incident on the given cameras. The list is one row per
   * camera, so deleting a row has to clear all of that camera's batches, not
   * just the newest one on display. Pass `null` to clear the camera-less
   * incidents that a deleted camera left behind.
   */
  deleteByCameras: (cameraIds: (number | null)[]) =>
    api.delete('/incidents/by-camera/', { data: { camera_ids: cameraIds } }),
  createFromDetection: (data: any) => api.post('/incidents/create-from-detection/', data),
};

export const detectionsAPI = {
  list: (params?: any) => api.get('/detections/', { params }),
  get: (id: number) => api.get(`/detections/${id}/`),
  setVerdict: (id: number, verdict: 'pending' | 'true' | 'false') =>
    api.patch(`/detections/${id}/verdict/`, { verdict }),
};

export const notificationsAPI = {
  list: (params?: any) => api.get('/notifications/', { params }),
  markRead: (id: number) => api.post(`/notifications/${id}/mark-read/`),
  markAllRead: () => api.post('/notifications/mark-all-read/'),
  unreadCount: () => api.get('/notifications/unread_count/'),
  vapidPublicKey: () => api.get<{ vapid_public_key: string }>('/notifications/vapid-public-key/'),
  savePushSubscription: (data: { endpoint: string; p256dh: string; auth: string }) =>
    api.post('/notifications/push-subscription/', data),
  deletePushSubscription: (endpoint: string) =>
    api.delete('/notifications/push-subscription/', { data: { endpoint } }),
};

export const analyticsAPI = {
  incidentSummary: () => api.get('/analytics/incident-summary/'),
  highRiskLocations: () => api.get('/analytics/high-risk-locations/'),
  peakHours: () => api.get('/analytics/peak-hours/'),
  responseTimes: () => api.get('/analytics/response-times/'),
  severityDistribution: () => api.get('/analytics/severity-distribution/'),
  trendAnalysis: (params?: any) => api.get('/analytics/trend-analysis/', { params }),
};

export const contactsAPI = {
  list: (params?: any) => api.get('/contacts/', { params }),
  get: (id: number) => api.get(`/contacts/${id}/`),
  create: (data: any) => api.post('/contacts/', data),
  update: (id: number, data: any) => api.put(`/contacts/${id}/`, data),
  delete: (id: number) => api.delete(`/contacts/${id}/`),
};

export const dispatchAPI = {
  getTimeline: (incidentId?: number) =>
    api.get('/dispatch/timeline/', { params: { incident: incidentId } }),
};

export const dispatchMessagesAPI = {
  list: (params?: any) => api.get('/dispatch/messages/', { params }),
  get: (id: number) => api.get(`/dispatch/messages/${id}/`),
  markRead: (id: number) => api.post(`/dispatch/messages/${id}/mark-read/`),
  delete: (id: number) => api.delete(`/dispatch/messages/${id}/`),
};

export const auditAPI = {
  list: (params?: any) => api.get('/audit/', { params }),
  actions: () => api.get('/audit/actions/'),
  recent: () => api.get('/audit/recent/'),
  logAiConfig: (changes: unknown[]) => api.post('/audit/ai-config/', { changes }),
};

export const aiConfigAPI = {
  get: () => api.get('/ai-config/settings/'),
  update: (data: any) => api.patch('/ai-config/settings/', data),
};

// AI service client — moved to aiApi.ts.
// Re-exported here for backward compatibility with any existing imports.
export { aiAPI, aiHttp } from './aiApi';

export default api;
