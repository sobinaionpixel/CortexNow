const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
const TOKEN_KEY = "cortexnow_token";
const USER_KEY = "cortexnow_user";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId?: string | null;
  clientTenantId?: string | null;
  pagePermissions?: string[];
  featurePermissions?: string[];
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(USER_KEY);
  return raw ? (JSON.parse(raw) as AuthUser) : null;
}

export function hasFeaturePermission(feature: string): boolean {
  const user = getStoredUser();
  return user?.role === "SUPER_ADMIN" || (user?.featurePermissions ?? []).includes(feature);
}

export function clearSession() {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}

function setSession(token: string, user: AuthUser) {
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (res.status === 401) {
    const body = await res.json().catch(() => null);
    if (token) {
      // A request we sent a token with was rejected: the token expired or was revoked.
      clearSession();
      throw new ApiError(401, "Your session expired. Please sign in again.");
    }
    throw new ApiError(401, body?.message ?? "Invalid email or password");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.message ?? "Request failed");
  }

  if (res.status === 204 || res.headers.get("Content-Length") === "0") {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export async function apiDownload(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (res.status === 401) {
    if (token) clearSession();
    throw new ApiError(401, token ? 'Your session expired. Please sign in again.' : 'Authentication required.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.message ?? 'Download failed.');
  }
  const disposition = res.headers.get('Content-Disposition');
  const filename = disposition?.match(/filename="?([^";]+)"?/i)?.[1] ?? null;
  return { blob: await res.blob(), filename };
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const data = await apiFetch<{ accessToken: string; user: AuthUser }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setSession(data.accessToken, data.user);
  return data.user;
}

export async function refreshSessionUser(): Promise<AuthUser> {
  const user = await apiFetch<AuthUser>("/auth/session", { method: "POST" });
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  return user;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiFetch<void>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function requestPasswordReset(email: string): Promise<void> {
  await apiFetch<void>("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  await apiFetch<void>("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, newPassword }) });
}
