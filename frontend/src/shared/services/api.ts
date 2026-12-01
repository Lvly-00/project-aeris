import axios from 'axios';
import {
  getAccessToken,
  setAccessToken,
  clearTokens,
} from '../utils/tokenStorage';

const RAW_BACKEND_URL = (import.meta.env.VITE_BACKEND_URL ?? '') as string;
const NORMALIZED_BACKEND = RAW_BACKEND_URL.trim().replace(/\/$/, '');
const BACKEND_URL =
  NORMALIZED_BACKEND === '' ||
  NORMALIZED_BACKEND === '/' ||
  NORMALIZED_BACKEND === 'same-origin'
    ? ''
    : NORMALIZED_BACKEND;
// Empty VITE_BACKEND_URL means "same origin" (used when Vercel proxies /api).
const API_BASE_URL = BACKEND_URL ? `${BACKEND_URL}/api` : '/api';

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
  // Always call through the same-origin proxy path (/api/...) so the
  // HttpOnly cookie is a first-party cookie from the browser's perspective.
  // Using BACKEND_URL here would send the request cross-origin to Render,
  // where the cookie is third-party and silently dropped by the browser.
  const response = await axios.post(
    `${API_BASE_URL}/auth/token/refresh/`,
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
  verify2FALogin: (email: string, code: string, device_id?: string, remember?: boolean) =>
    api.post('/accounts/login-verify-2fa/', { email, code, device_id, remember }),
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
  // of the `api` interceptors. Must use API_BASE_URL (same-origin proxy path)
  // — not BACKEND_URL — so the cookie is first-party on Vercel and not
  // dropped by the browser as a third-party cookie.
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
  getProfile: () =>
    api.get('/accounts/me/'),
  updateProfile: (data: any) =>
    api.patch('/accounts/me/', data, {
      headers: data instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : {},
    }),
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
  create: (data: FormData | any) => api.post('/incidents/', data, {
    headers: data instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : {},
  }),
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
  createFromDetection: (data: any) => api.post('/incidents/create-from-detection/', data, {
    headers: data instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : {},
  }),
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
};

export const aiConfigAPI = {
  get: () => api.get('/ai-config/settings/'),
  update: (data: any) => api.patch('/ai-config/settings/', data),
};

// AI service client — moved to aiApi.ts.
// Re-exported here for backward compatibility with any existing imports.
export { aiAPI, aiHttp } from './aiApi';

export default api;
