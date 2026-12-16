import {
  apiFetch,
  clearStoredAccessToken,
  getStoredAccessToken,
  markCookieSessionActive,
  markIntentionalLogout,
  setStoredAccessToken,
} from "@/lib/api/client";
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
  } else {
    markCookieSessionActive(true, true);
  }
  return res;
}

export async function logoutApi(): Promise<void> {
  // 서버 응답 대기(최대 5초) 전 로컬 토큰·세션 에포크·로그아웃 마커를 즉시 정리하고,
  // 서버 블랙리스트 폐기를 위해 스냅샷 토큰을 Authorization 헤더로 전달 (v2.27)
  const tokenToRevoke = getStoredAccessToken();
  markIntentionalLogout();
  clearStoredAccessToken();
  await apiFetch<void>("/auth/logout", {
    method: "POST",
    token: tokenToRevoke ?? undefined,
    skipAuthEvent: true,
    timeoutMs: 5_000,
  });
}

export async function getMeApi(): Promise<UserSummary> {
  const me = await apiFetch<UserSummary>("/auth/me", {
    method: "GET",
    skipAuthEvent: true,
  });
  if (!getStoredAccessToken()) {
    markCookieSessionActive(true);
  }
  return me;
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
