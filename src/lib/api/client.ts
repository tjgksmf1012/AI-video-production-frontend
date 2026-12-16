import { API_BASE_URL } from "@/lib/config";

export const TOKEN_LOCAL_KEY = "cnsu_access_token_local";
export const TOKEN_SESSION_KEY = "cnsu_access_token_session";
export const LOGOUT_MARKER_KEY = "cnsu_logout_ts";
const REMEMBER_PREF_KEY = "cnsu_remember_pref";

export function markIntentionalLogout(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOGOUT_MARKER_KEY, String(Date.now()));
  } catch {
    // ignore storage restrictions
  }
}

let memoryAccessToken: string | null = null;
let sessionEpoch = 0;
let cookieSessionActive = false;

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

export function getSessionEpoch(): number {
  return sessionEpoch;
}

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

export interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  params?: Record<string, string | number | boolean | null | undefined>;
  token?: string;
  timeoutMs?: number;
  /** true이면 401 응답 시 전역 세션 만료 모달 이벤트를 발생시키지 않음 (로그인/초기 세션 확인용) */
  skipAuthEvent?: boolean;
}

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
 * S3 / MinIO Presigned PUT URL로 브라우저에서 직접 파일 업로드 (HTTPS 또는 로컬/동일 API 오리진만 허용, 60초 타임아웃)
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
