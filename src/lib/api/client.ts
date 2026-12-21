/**
 * 포털 공통 HTTP 클라이언트 · 인증 세션 상태 관리 · Presigned 업로더 모듈
 *
 * 역할:
 * - 모든 도메인 API 모듈(`auth.ts`, `requests.ts`, `publications.ts`, `admin.ts`)이 공유하는
 *   단일 `fetch` 래퍼(`apiFetch`)와 표준 예외(`ApiError`)를 제공합니다.
 * - 브라우저의 Bearer JWT 저장소, HttpOnly 쿠키 세션 플래그, 멀티탭 로그아웃 동기화,
 *   S3/MinIO Presigned PUT 직접 업로드를 중앙에서 안전하게 제어합니다.
 *
 * 연결 구성:
 * - 상위 호출자: `src/lib/api/*.ts`, `AppStoreProvider` (`cnsu:session-expired` 및 `storage` 이벤트 구독)
 * - 환경 설정: `src/lib/config.ts` (`API_BASE_URL`)
 *
 * 핵심 보안·동시성 설계:
 * 1. **세션 에포크(`sessionEpoch`) 가드**: 이전 세션에서 출발해 뒤늦게 도착한 401 응답이
 *    방금 로그인한 새 세션을 지우지 않도록 요청 시점 에포크·토큰 일치 시에만 만료 이벤트를 발송합니다.
 * 2. **비정상 게이트웨이 응답 방어**: 프록시/로드밸런서가 HTML 에러 페이지나 비-JSON 본문을 반환할 때
 *    `UNEXPECTED_HTML_RESPONSE` / `UNEXPECTED_CONTENT_TYPE` / `INVALID_JSON_RESPONSE`로 명확히 분류합니다.
 * 3. **Presigned URL 출처 검증**: `isAllowedUploadOrigin`으로 HTTPS 또는 로컬/동일 API 오리진만 업로드를 허용합니다.
 */
import { API_BASE_URL } from "@/lib/config";

// ==========================================================================
// 1. 인증 토큰 저장소 · 세션 에포크 · 멀티탭 동기화 상태 관리
// ==========================================================================

/** "로그인 유지" 체크 시 Access Token을 영속 저장하는 localStorage 키 */
export const TOKEN_LOCAL_KEY = "cnsu_access_token_local";
/** "로그인 유지" 미체크 시 현재 브라우저 탭에만 보관하는 sessionStorage 키 */
export const TOKEN_SESSION_KEY = "cnsu_access_token_session";
/** 명시적 로그아웃 시각 기록 키 — 타 탭의 `storage` 이벤트가 로그아웃을 감지해 동시 종료하도록 트리거 */
export const LOGOUT_MARKER_KEY = "cnsu_logout_ts";
/** 사용자의 "로그인 유지" 선호 상태 기록 키 */
const REMEMBER_PREF_KEY = "cnsu_remember_pref";

/**
 * 사용자가 명시적으로 로그아웃했음을 localStorage 타임스탬프로 기록합니다.
 * - 다른 열려 있는 탭에서 `storage` 이벤트를 통해 즉각 로컬 세션을 비울 수 있게 합니다.
 */
export function markIntentionalLogout(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOGOUT_MARKER_KEY, String(Date.now()));
  } catch {
    // ignore storage restrictions
  }
}

/** 스토리지 I/O 반복을 줄이기 위한 현재 탭 인메모리 Access Token 캐시 */
let memoryAccessToken: string | null = null;
/**
 * 세션 세대 번호(단조 증가 카운터).
 * - 로그인/로그아웃/세션 초기화 시마다 +1 증가하여, 구세대 요청의 지연 401과 현재 세션을 구분합니다.
 */
let sessionEpoch = 0;
/** Bearer 토큰 없이 HttpOnly 쿠키만으로 인증된 상태인지 여부 */
let cookieSessionActive = false;

/**
 * HttpOnly 쿠키 기반 세션 활성 상태를 갱신하고 필요 시 세션 에포크를 증가시킵니다.
 * - `forceNewEpoch=true`: 새 로그인 직후 이전 쿠키 세션의 잔여 401을 차단하기 위해 강제로 새 세대를 엽니다.
 */
export function markCookieSessionActive(active: boolean, forceNewEpoch = false): void {
  if (active) {
    if (!cookieSessionActive || forceNewEpoch) {
      sessionEpoch += 1;
    }
    cookieSessionActive = true;
  } else {
    cookieSessionActive = false;
    sessionEpoch += 1;
  }
}

/** 현재 탭의 세션 에포크 번호를 반환합니다(외부 스토어의 비동기 응답 정합성 비교용). */
export function getSessionEpoch(): number {
  return sessionEpoch;
}

/**
 * 401 응답 수신 시, 해당 요청이 **현재 활성 세션**에서 나간 요청일 때만 토큰을 비우고
 * 전역 `cnsu:session-expired` 이벤트를 발생시킵니다.
 * - 요청 시점 `reqEpoch === sessionEpoch`이고 Bearer 토큰 또는 쿠키 세션 상태가 일치해야만 발동해
 *   로그인 전환 직후의 레이스 컨디션(새 세션 오인 만료)을 차단합니다.
 */
export function notifySessionExpiredIfActive(reqEpoch: number, authToken: string | null): void {
  if (typeof window === "undefined") return;
  const currentToken = getStoredAccessToken();
  const bearerMatches = Boolean(authToken) && authToken === currentToken;
  const cookieMatches = !authToken && !currentToken && cookieSessionActive;
  if (reqEpoch === sessionEpoch && (bearerMatches || cookieMatches)) {
    clearStoredAccessToken();
    window.dispatchEvent(new CustomEvent("cnsu:session-expired"));
  }
}

/**
 * Spring Security HttpOnly 쿠키 인증과 Bearer JWT 인증을 모두 지원합니다.
 * 백엔드가 로그인 응답으로 accessToken을 내려주면 자동 저장해 Authorization 헤더에 첨부하고,
 * 쿠키 기반 인증만 사용하면 credentials: "include"로 자동 전송됩니다.
 * - 조회 우선순위: 메모리 캐시 → `sessionStorage`(탭 전용) → `localStorage`(로그인 유지).
 */
export function getStoredAccessToken(): string | null {
  if (memoryAccessToken) return memoryAccessToken;
  if (typeof window === "undefined") return null;
  try {
    const token =
      window.sessionStorage.getItem(TOKEN_SESSION_KEY) ??
      window.localStorage.getItem(TOKEN_LOCAL_KEY);
    memoryAccessToken = token;
    return token;
  } catch {
    return null;
  }
}

/** 현재 세션이 "로그인 유지(localStorage)" 모드인지 여부를 추정해 반환합니다. */
export function getRememberLoginPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.sessionStorage.getItem(TOKEN_SESSION_KEY)) return false;
    if (window.localStorage.getItem(TOKEN_LOCAL_KEY)) return true;
    return window.sessionStorage.getItem(REMEMBER_PREF_KEY) === "true" ||
      window.localStorage.getItem(REMEMBER_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

/** 타 탭의 localStorage 변경(로그아웃/재로그인) 시 메모리 캐시 즉시 동기화 */
export function syncAccessTokenFromStorage(): string | null {
  if (typeof window === "undefined") {
    memoryAccessToken = null;
    return null;
  }
  try {
    const token =
      window.sessionStorage.getItem(TOKEN_SESSION_KEY) ??
      window.localStorage.getItem(TOKEN_LOCAL_KEY);
    memoryAccessToken = token;
    return token;
  } catch {
    memoryAccessToken = null;
    return null;
  }
}

/**
 * Access Token을 메모리 및 웹 스토리지에 저장하거나 삭제(`token = null`)합니다.
 * - 저장소 전환 시 반대쪽 스토리지 키를 함께 정리해 `sessionStorage`/`localStorage` 간 구토큰 충돌을 막습니다.
 * - 호출될 때마다 `sessionEpoch`를 증가시켜 이전 세션의 잔여 응답과 분리합니다.
 */
export function setStoredAccessToken(token: string | null, remember = false): void {
  memoryAccessToken = token;
  sessionEpoch += 1;
  if (!token) {
    cookieSessionActive = false;
  }
  if (typeof window === "undefined") return;
  try {
    if (!token) {
      window.localStorage.removeItem(TOKEN_LOCAL_KEY);
      window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
      return;
    }
    if (remember) {
      window.localStorage.setItem(TOKEN_LOCAL_KEY, token);
      window.localStorage.setItem(REMEMBER_PREF_KEY, "true");
      window.localStorage.removeItem(LOGOUT_MARKER_KEY);
      window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
      window.sessionStorage.removeItem(REMEMBER_PREF_KEY);
    } else {
      window.sessionStorage.setItem(TOKEN_SESSION_KEY, token);
      window.sessionStorage.setItem(REMEMBER_PREF_KEY, "false");
      window.localStorage.removeItem(TOKEN_LOCAL_KEY);
      window.localStorage.removeItem(REMEMBER_PREF_KEY);
      window.localStorage.removeItem(LOGOUT_MARKER_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

/** 현재 탭 및 영속 스토리지의 Access Token을 모두 비우고 세션을 종료합니다. */
export function clearStoredAccessToken(): void {
  setStoredAccessToken(null);
}

/** 타 탭 명시적 로그아웃·스토리지 초기화 수신 시 로컬 세션 캐시/에포크 정리 (localStorage 재쓰기 금지 — v2.27) */
export function resetLocalSessionState(): void {
  memoryAccessToken = null;
  cookieSessionActive = false;
  sessionEpoch += 1;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
  } catch {
    // ignore storage restrictions
  }
}

// ==========================================================================
// 2. API 표준 예외 클래스 및 호출 옵션 인터페이스
// ==========================================================================

/**
 * 모든 `apiFetch` / `uploadToPresignedUrl` 실패 시 던져지는 표준 예외 객체.
 * - `status`: HTTP 상태 코드 (네트워크 단절은 `0`, 타임아웃은 `408`, 클라이언트 취소는 `499`)
 * - `code`: 백엔드 비즈니스 에러 코드 또는 프론트 분류 코드(`TIMEOUT`, `ABORTED`, `NETWORK_ERROR` 등)
 * - `fieldErrors`: Spring `@Valid` / RFC7807 검증 실패 시 필드별 한국어 상세 사유 맵
 */
export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string>;

  constructor(
    status: number,
    message: string,
    opts?: { code?: string; fieldErrors?: Record<string, string> },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = opts?.code;
    this.fieldErrors = opts?.fieldErrors;
  }
}

/**
 * `catch (err)` 블록에서 사용자 토스트/인라인 알림에 바로 표시할 안전한 한국어 오류 메시지를 추출합니다.
 * - `ApiError`에 `fieldErrors`가 존재하고 메인 메시지에 포함되지 않았으면 첫 번째 필드 사유를 괄호로 덧붙입니다.
 */
export function extractErrorMessage(err: unknown, fallback = "요청 처리 중 오류가 발생했습니다."): string {
  if (err instanceof ApiError) {
    if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
      const firstDetail = Object.values(err.fieldErrors).find(
        (v) => typeof v === "string" && v.trim().length > 0,
      );
      if (firstDetail && !err.message.includes(firstDetail)) {
        return `${err.message} (${firstDetail})`;
      }
    }
    return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** `apiFetch` 호출 옵션 (`RequestInit` 확장) */
export interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  /** JSON 직렬화할 객체, 원문 문자열, 또는 파일 업로드용 `FormData` */
  body?: unknown;
  /** URL 쿼리 스트링 파라미터 (`null`/`undefined`/빈 문자열은 자동 제외) */
  params?: Record<string, string | number | boolean | null | undefined>;
  /** 저장된 토큰 대신 강제로 사용할 1회성 Bearer 토큰(예: 로그아웃 블랙리스트 폐기용 스냅샷) */
  token?: string;
  /** 요청 제한 시간(밀리초, 기본 30초) */
  timeoutMs?: number;
  /** true이면 401 응답 시 전역 세션 만료 모달 이벤트를 발생시키지 않음 (로그인/초기 세션 확인용) */
  skipAuthEvent?: boolean;
}

// ==========================================================================
// 3. URL 조립 · HTTP 상태 기본 문구 · 오류 본문 파싱
// ==========================================================================

/** `API_BASE_URL`과 상대 경로·유효 쿼리 파라미터를 결합해 최종 요청 URL을 생성합니다. */
function buildUrl(
  path: string,
  params?: Record<string, string | number | boolean | null | undefined>,
): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const base = `${API_BASE_URL}${normalizedPath}`;
  if (!params) return base;

  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    qs.set(key, String(value));
  }
  const queryStr = qs.toString();
  return queryStr ? `${base}?${queryStr}` : base;
}

/** 서버가 커스텀 한국어 메시지를 보내지 않았을 때 HTTP 상태 코드별로 대체할 기본 안내 문구 */
function defaultStatusMessage(status: number): string {
  switch (status) {
    case 400:
      return "입력값을 다시 확인해 주세요.";
    case 401:
      return "로그인이 필요하거나 세션이 만료되었습니다.";
    case 403:
      return "이 작업을 수행할 권한이 없습니다.";
    case 404:
      return "요청하신 데이터를 찾을 수 없습니다.";
    case 409:
      return "이미 존재하거나 현재 상태와 충돌하는 요청입니다.";
    case 413:
      return "업로드 가능한 최대 파일 크기(20MB)를 초과했습니다.";
    case 422:
      return "요청 데이터 검증에 실패했습니다.";
    case 423:
      return "보안상 계정이 잠겨 있습니다. 입학홍보처 관리자에게 문의해 주세요.";
    case 429:
      return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
    default:
      return status >= 500
        ? "서버에 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."
        : `요청에 실패했습니다. (HTTP ${status})`;
  }
}

/**
 * Spring 기본 에러 응답이나 프록시가 그대로 내려주는 원시 영문 HTTP 문구 집합.
 * - 이 목록에 해당하는 문자열은 사용자 화면에 그대로 노출하지 않고 `defaultStatusMessage` 한국어 문구로 치환합니다.
 */
const RAW_ENGLISH_HTTP_ERRORS = new Set([
  "Bad Request",
  "Unauthorized",
  "Forbidden",
  "Not Found",
  "Method Not Allowed",
  "Conflict",
  "Payload Too Large",
  "Content Too Large",
  "Unprocessable Entity",
  "Too Many Requests",
  "Internal Server Error",
  "Bad Gateway",
  "Service Unavailable",
  "Gateway Timeout",
  "No message available",
]);

/** Spring / RFC7807 배열형·맵형 fieldErrors/errors 응답을 안전하게 Record<string, string>으로 정규화 (v2.27) */
export function normalizeFieldErrors(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string> = {};
  if (Array.isArray(raw)) {
    raw.forEach((entry, idx) => {
      if (typeof entry === "string" && entry.trim()) {
        out[String(idx)] = entry.trim();
      } else if (entry && typeof entry === "object") {
        const rec = entry as Record<string, unknown>;
        const msg =
          typeof rec.defaultMessage === "string" && rec.defaultMessage.trim()
            ? rec.defaultMessage.trim()
            : typeof rec.message === "string" && rec.message.trim()
              ? rec.message.trim()
              : "";
        if (msg) {
          const key =
            typeof rec.field === "string" && rec.field.trim()
              ? rec.field.trim()
              : String(idx);
          if (!out[key]) out[key] = msg;
        }
      }
    });
  } else {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) {
        out[key] = value.trim();
      } else if (Array.isArray(value)) {
        const firstStr = value.find(
          (item): item is string => typeof item === "string" && item.trim().length > 0,
        );
        if (firstStr) out[key] = firstStr.trim();
      }
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * 오류 응답(`!res.ok`) 본문을 읽어 `message`, `code`, `fieldErrors`를 추출합니다.
 * - Spring 커스텀 포맷(`message`), RFC7807(`detail`/`title`), 기본 Spring 에러(`error`) 순으로
 *   유효한 메시지를 찾되, 원시 영문 HTTP 문구는 걸러내고 한국어 기본 문구로 대체합니다.
 */
async function parseErrorPayload(
  res: Response,
  fallbackOverride?: string,
): Promise<{
  message: string;
  code?: string;
  fieldErrors?: Record<string, string>;
}> {
  const fallback = fallbackOverride ?? defaultStatusMessage(res.status);
  try {
    const text = await res.text();
    if (!text) return { message: fallback };
    const parsedRaw: unknown = JSON.parse(text);
    if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
      return { message: fallback };
    }
    const parsed = parsedRaw as Record<string, unknown>;
    const candidates = [parsed.message, parsed.detail, parsed.title, parsed.error];
    const cleanMsg = candidates.find(
      (c): c is string =>
        typeof c === "string" && c.trim().length > 0 && !RAW_ENGLISH_HTTP_ERRORS.has(c.trim()),
    );
    const fieldErrors = normalizeFieldErrors(parsed.fieldErrors ?? parsed.errors);
    return {
      message: cleanMsg ?? fallback,
      code: typeof parsed.code === "string" ? parsed.code : undefined,
      fieldErrors,
    };
  } catch {
    return { message: fallback };
  }
}

// ==========================================================================
// 4. 핵심 REST API 호출기 (apiFetch)
// ==========================================================================

/**
 * Spring Boot 백엔드 REST API 공통 호출 함수.
 *
 * 주요 처리 흐름:
 * 1. `FormData`가 아니면 `Content-Type: application/json`을 자동 설정(FormData는 브라우저가 multipart boundary를 붙이도록 비워둠).
 * 2. 쿠키(`credentials: "include"`)와 저장된 Bearer JWT를 함께 전송하고 요청 시점 `sessionEpoch`를 스냅샷.
 * 3. 외부 호출자의 `AbortSignal`과 내부 `timeoutMs` 타이머를 하나의 `AbortController`로 통합해
 *    시간 초과(`408 TIMEOUT`)와 컴포넌트 언마운트/검색 취소(`499 ABORTED`)를 정확히 구분.
 * 4. 401 응답 시 세대·토큰 일치 검증 후 전역 세션 만료 이벤트를 발송.
 * 5. 204 No Content 및 빈 본문은 `undefined` 반환, HTML/비-JSON 응답은 `ApiError(502)`로 차단.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const {
    body,
    params,
    token,
    headers,
    timeoutMs = 30_000,
    skipAuthEvent = false,
    signal,
    ...rest
  } = options;

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const authToken = token ?? getStoredAccessToken();
  // 요청 출발 시점의 세션 세대를 캡처해 응답 시점의 세션과 대조(지연 401 레이스 방지)
  const reqEpoch = sessionEpoch;

  const mergedHeaders = new Headers(headers);
  if (!isFormData && body !== undefined && !mergedHeaders.has("Content-Type")) {
    mergedHeaders.set("Content-Type", "application/json");
  }
  if (!mergedHeaders.has("Accept")) {
    mergedHeaders.set("Accept", "application/json");
  }
  if (authToken && !mergedHeaders.has("Authorization")) {
    mergedHeaders.set("Authorization", `Bearer ${authToken}`);
  }

  // 외부 signal 취소와 내부 timeoutMs 만료를 하나의 AbortController로 중계
  const controller = new AbortController();
  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const onExternalAbort = () => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      timeoutId = undefined;
    }
    controller.abort();
  };

  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    timeoutId = setTimeout(() => {
      if (signal?.aborted) return;
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  try {
    const res = await fetch(buildUrl(path, params), {
      ...rest,
      credentials: "include",
      headers: mergedHeaders,
      signal: controller.signal,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
    });

    if (res.status === 401 && !skipAuthEvent && typeof window !== "undefined") {
      // 미인증 선행 요청이나 이전 세션 토큰의 지연 401이 방금 발급된 새 세션을 지우지 않도록 세대·토큰 일치 시에만 만료 처리 (QA13 · v2.22 쿠키 인증 포함)
      notifySessionExpiredIfActive(reqEpoch, authToken);
    }

    if (!res.ok) {
      const parsed = await parseErrorPayload(res);
      throw new ApiError(res.status, parsed.message, {
        code: parsed.code,
        fieldErrors: parsed.fieldErrors,
      });
    }

    if (res.status === 204) {
      await res.text().catch(() => {});
      return undefined as T;
    }

    // 리버스 프록시/방화벽이 200 OK로 HTML 로그인·차단 페이지를 내려주는 비정상 상황 방어
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("text/html")) {
      throw new ApiError(
        502,
        "서버 응답을 정상적으로 받아오지 못했습니다. 잠시 후 다시 시도해 주세요.",
        { code: "UNEXPECTED_HTML_RESPONSE" },
      );
    }

    const rawText = await res.text();
    if (!rawText.trim()) {
      return undefined as T;
    }

    const isJsonContentType = /(?:application\/json|\+json)(?:;|$)/i.test(contentType);
    if (!isJsonContentType) {
      throw new ApiError(
        502,
        "예상하지 못한 서버 응답 형식을 받았습니다. 잠시 후 다시 시도해 주세요.",
        { code: "UNEXPECTED_CONTENT_TYPE" },
      );
    }

    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw new ApiError(502, "서버에서 전달된 데이터를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.", {
        code: "INVALID_JSON_RESPONSE",
      });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err instanceof DOMException || err instanceof Error) && err.name === "AbortError") {
      if (timedOut && !signal?.aborted) {
        throw new ApiError(408, "서버 응답 시간이 초과되었습니다. 네트워크 상태를 확인해 주세요.", {
          code: "TIMEOUT",
        });
      }
      throw new ApiError(499, "요청이 취소되었습니다.", { code: "ABORTED" });
    }
    throw new ApiError(
      0,
      "서버와 연결할 수 없습니다. 네트워크 상태를 확인한 뒤 잠시 후 다시 시도해 주세요.",
      { code: "NETWORK_ERROR" },
    );
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

// ==========================================================================
// 5. S3 / MinIO Presigned PUT 직접 업로드
// ==========================================================================

/**
 * 서버가 내려준 Presigned 업로드 대상 URL의 안전성 검증.
 * - HTTPS는 허용하고, 평문 HTTP는 동일 API 오리진·현재 브라우저 오리진·로컬호스트 개발 환경에만 제한적으로 허용합니다.
 */
function isAllowedUploadOrigin(uploadUrl: string): boolean {
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const parsed = new URL(uploadUrl, base);
    if (parsed.protocol === "https:") return true;
    if (parsed.protocol === "http:") {
      const apiOrigin = new URL(API_BASE_URL, base).origin;
      if (parsed.origin === apiOrigin) return true;
      if (typeof window !== "undefined" && parsed.origin === window.location.origin) return true;
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * S3 / MinIO / 로컬 스토리지 Presigned PUT URL로 브라우저에서 직접 파일 업로드
 * (HTTPS 또는 로컬/동일 API 오리진만 허용, 기본 60초 타임아웃).
 * - 백엔드 WAS 메모리를 거치지 않고 대용량 이미지 바이너리를 스토리지로 직접 전송하며,
 *   Presigned 서명 검증이 깨지지 않도록 서버가 지정한 `extraHeaders`를 그대로 전달합니다.
 */
export async function uploadToPresignedUrl(
  uploadUrl: string,
  file: File,
  extraHeaders?: Record<string, string>,
  timeoutMs = 60_000,
  contentType?: string,
): Promise<void> {
  if (!isAllowedUploadOrigin(uploadUrl)) {
    throw new ApiError(400, "안전하지 않은 파일 업로드 주소입니다.", {
      code: "INVALID_UPLOAD_URL",
    });
  }

  const controller = new AbortController();
  const timeoutId =
    typeof window !== "undefined"
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : setTimeout(() => controller.abort(), timeoutMs);

  try {
    const uploadHeaders = new Headers(extraHeaders);
    // Presigned URL 서명 대상 Content-Type과 일치하도록 미지정 시에만 기본 MIME 설정
    if (!uploadHeaders.has("content-type")) {
      uploadHeaders.set("Content-Type", contentType || file.type || "application/octet-stream");
    }
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: uploadHeaders,
      body: file,
      signal: controller.signal,
    });

    if (!res.ok) {
      const errPayload = await parseErrorPayload(
        res,
        "파일 스토리지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      );
      throw new ApiError(res.status, errPayload.message, {
        code: errPayload.code ?? "PRESIGNED_UPLOAD_FAILED",
        fieldErrors: errPayload.fieldErrors,
      });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err instanceof DOMException || err instanceof Error) && err.name === "AbortError") {
      throw new ApiError(408, "파일 업로드 시간이 초과되었습니다. 네트워크 상태를 확인해 주세요.", {
        code: "UPLOAD_TIMEOUT",
      });
    }
    throw new ApiError(0, "파일 스토리지 서버에 연결할 수 없습니다.", {
      code: "UPLOAD_NETWORK_ERROR",
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
