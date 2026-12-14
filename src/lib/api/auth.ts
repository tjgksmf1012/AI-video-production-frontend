import { apiFetch, clearStoredAccessToken, setStoredAccessToken } from "@/lib/api/client";
import type { ChangePasswordPayload, LoginPayload, LoginResponse } from "@/lib/api/types";
import type { UserSummary } from "@/types/domain";

/**
 * S01 인증 API (/api/v1/auth/*)
 */
export async function loginApi(payload: LoginPayload): Promise<LoginResponse> {
  const res = await apiFetch<LoginResponse>("/auth/login", {
    method: "POST",
    body: payload,
    skipAuthEvent: true,
  });
  if (res.accessToken) {
    setStoredAccessToken(res.accessToken, payload.remember ?? true);
  }
  return res;
}

export async function logoutApi(): Promise<void> {
  try {
    await apiFetch<void>("/auth/logout", {
      method: "POST",
      keepalive: true,
      skipAuthEvent: true,
    });
  } finally {
    clearStoredAccessToken();
  }
}

export async function getMeApi(): Promise<UserSummary> {
  return apiFetch<UserSummary>("/auth/me", {
    method: "GET",
    skipAuthEvent: true,
  });
}

export async function changePasswordApi(payload: ChangePasswordPayload): Promise<void> {
  await apiFetch<void>("/auth/change-password", {
    method: "POST",
    body: payload,
  });
}

export async function requestPasswordResetApi(email: string): Promise<void> {
  await apiFetch<void>("/auth/password-reset-request", {
    method: "POST",
    body: { email },
    skipAuthEvent: true,
  });
}
