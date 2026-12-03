import { API_BASE_URL } from "@/lib/config";

const TOKEN_LOCAL_KEY = "cnsu_access_token_local";
const TOKEN_SESSION_KEY = "cnsu_access_token_session";

let memoryAccessToken: string | null = null;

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

export function setStoredAccessToken(token: string | null, remember = true): void {
  memoryAccessToken = token;
  if (typeof window === "undefined") return;
  try {
    if (!token) {
      window.localStorage.removeItem(TOKEN_LOCAL_KEY);
      window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
      return;
    }
    if (remember) {
      window.localStorage.setItem(TOKEN_LOCAL_KEY, token);
      window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(TOKEN_SESSION_KEY, token);
      window.localStorage.removeItem(TOKEN_LOCAL_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function clearStoredAccessToken(): void {
  setStoredAccessToken(null);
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
  if (err instanceof ApiError) return err.message;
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
    case 422:
      return "요청 데이터 검증에 실패했습니다.";
    case 429:
      return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
    default:
      return status >= 500
        ? "서버에 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."
        : `요청에 실패했습니다. (HTTP ${status})`;
  }
}

async function parseErrorPayload(res: Response): Promise<{
  message: string;
  code?: string;
  fieldErrors?: Record<string, string>;
}> {
  const fallback = defaultStatusMessage(res.status);
  try {
    const text = await res.text();
    if (!text) return { message: fallback };
    const parsed = JSON.parse(text) as {
      message?: string;
      detail?: string;
      title?: string;
      error?: string;
      code?: string;
      fieldErrors?: Record<string, string>;
      errors?: Record<string, string>;
    };
    const msg = parsed.message || parsed.detail || parsed.title || parsed.error || fallback;
    return {
      message: msg,
      code: parsed.code,
      fieldErrors: parsed.fieldErrors ?? parsed.errors,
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
  const timeoutId =
    typeof window !== "undefined"
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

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
      clearStoredAccessToken();
      window.dispatchEvent(new CustomEvent("cnsu:session-expired"));
    }

    if (!res.ok) {
      const parsed = await parseErrorPayload(res);
      throw new ApiError(res.status, parsed.message, {
        code: parsed.code,
        fieldErrors: parsed.fieldErrors,
      });
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      const text = await res.text();
      return (text ? (text as unknown) : undefined) as T;
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(408, "서버 응답 시간이 초과되었습니다. 네트워크 상태를 확인해 주세요.", {
        code: "TIMEOUT",
      });
    }
    throw new ApiError(
      0,
      "백엔드 서버에 연결할 수 없습니다. 서버 실행 상태와 CORS 설정을 확인해 주세요.",
      { code: "NETWORK_ERROR" },
    );
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * S3 / MinIO Presigned PUT URL로 브라우저에서 직접 파일 업로드
 */
export async function uploadToPresignedUrl(
  uploadUrl: string,
  file: File,
  extraHeaders?: Record<string, string>,
): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      ...extraHeaders,
    },
    body: file,
  });

  if (!res.ok) {
    throw new ApiError(
      res.status,
      "파일 스토리지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      { code: "PRESIGNED_UPLOAD_FAILED" },
    );
  }
}
