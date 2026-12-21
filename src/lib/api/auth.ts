/**
 * S01 인증·계정 보안 API 모듈 (`/api/v1/auth/*`)
 *
 * 역할:
 * - 로그인, 로그아웃, 현재 세션 사용자 조회, 비밀번호 변경 및 초기화 요청을 Spring Boot 인증 컨트롤러와 연동합니다.
 *
 * 연결 구성:
 * - 프론트엔드 화면/스토어: `src/app/login/page.tsx`(S01 로그인), `AppStoreProvider`(초기 부트스트랩·로그아웃),
 *   비밀번호 변경 모달(`AppShell` / 강제 변경 플로우)
 * - 백엔드 엔드포인트: `AuthController` (`/api/v1/auth/login`, `/logout`, `/me`, `/change-password`, `/password-reset-request`)
 *
 * 핵심 인증 설계:
 * - Bearer JWT(`accessToken`) 방식과 Spring Security `HttpOnly` 쿠키 방식을 모두 지원합니다.
 * - 로그인/초기 세션 확인처럼 401이 정상 흐름인 호출에는 `skipAuthEvent: true`를 지정해
 *   전역 "세션 만료" 모달이 오동작하지 않도록 합니다.
 */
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
 * 이메일·비밀번호로 로그인합니다 (`POST /api/v1/auth/login`).
 * - 응답에 `accessToken`이 포함되면 `remember` 옵션에 따라 localStorage 또는 sessionStorage에 보관합니다.
 * - 토큰 없이 HttpOnly 쿠키만 발급하는 서버 구성이면 쿠키 세션 활성 플래그와 새 세션 에포크를 기록합니다.
 */
export async function loginApi(payload: LoginPayload): Promise<LoginResponse> {
  const res = await apiFetch<LoginResponse>("/auth/login", {
    method: "POST",
    body: payload,
    // 로그인 실패(401)는 폼 인라인 오류로 처리해야 하므로 전역 세션 만료 이벤트를 억제
    skipAuthEvent: true,
  });
  if (res.accessToken) {
    setStoredAccessToken(res.accessToken, payload.remember ?? true);
  } else {
    markCookieSessionActive(true, true);
  }
  return res;
}

/**
 * 현재 세션을 종료하고 서버 측 토큰 블랙리스트 폐기를 요청합니다 (`POST /api/v1/auth/logout`).
 * - 서버 응답이 지연되거나 네트워크가 끊겨도 클라이언트 인증 상태가 남지 않도록
 *   호출 직전에 로컬 토큰·세션 에포크·타 탭 동기화용 로그아웃 마커를 먼저 정리합니다.
 */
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

/**
 * 현재 로그인한 사용자 프로필 및 권한 정보를 조회합니다 (`GET /api/v1/auth/me`).
 * - 앱 초기 마운트 및 새로고침 시 세션 유효성을 확인하는 용도로 호출됩니다.
 * - 로컬 Bearer 토큰이 없는데 200 응답이 왔다면 HttpOnly 쿠키 인증이 살아 있는 상태이므로 쿠키 세션을 활성화합니다.
 */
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

/**
 * 로그인한 사용자의 비밀번호를 변경합니다 (`POST /api/v1/auth/change-password`).
 * - 임시 비밀번호 최초 로그인(`mustChangePassword: true`) 강제 변경과 일반 비밀번호 변경 모두에 사용됩니다.
 */
export async function changePasswordApi(payload: ChangePasswordPayload): Promise<void> {
  await apiFetch<void>("/auth/change-password", {
    method: "POST",
    body: payload,
  });
}

/**
 * 비밀번호 분실 시 관리자에게 초기화 알림/요청을 접수합니다 (`POST /api/v1/auth/password-reset-request`).
 * - 비인증 상태(로그인 화면)에서 호출되므로 `skipAuthEvent: true`를 설정합니다.
 */
export async function requestPasswordResetApi(email: string): Promise<void> {
  await apiFetch<void>("/auth/password-reset-request", {
    method: "POST",
    body: { email },
    skipAuthEvent: true,
  });
}
