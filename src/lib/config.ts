/**
 * 포털 런타임 환경 설정
 * - NEXT_PUBLIC_API_BASE_URL: Spring Boot REST API 기본 주소 (기본 http://localhost:8080/api/v1)
 * - NEXT_PUBLIC_USE_MOCK: "true"를 명시할 때만 로컬 목업 스토어 동작 (기본값 false — Fail-Closed 실서버 연동)
 * - NEXT_PUBLIC_DEMO_MODE: 개발자 빠른 로그인 버튼 노출 여부 (실서비스 기본 false)
 */
const defaultApiBase =
  process.env.NODE_ENV === "production" ? "/api/v1" : "http://localhost:8080/api/v1";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || defaultApiBase
).replace(/\/+$/, "");

export const USE_MOCK_API = process.env.NEXT_PUBLIC_USE_MOCK === "true";

export const IS_DEMO_MODE = USE_MOCK_API && process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const PORTAL_META = {
  universityName: "충남도립대학교",
  departmentName: "입학홍보처",
  address: "충청남도 청양군 청양읍 학사길 55",
  phone: "041-635-6600",
  admissionUrl: "https://ipsi.cnsu.ac.kr",
  version: "v2.32",
} as const;

/** 외부 수험생·학부모 공개 화면에서 내부 QA/테스트 접두어를 안전하게 제거합니다. */
export function cleanPublicTitle(raw?: string | null): string {
  if (!raw) return "";
  return raw.replace(/^\s*\[(?:QA[^\]]*|TEST[^\]]*|SHOWCASE[^\]]*)\]\s*/gi, "").trim() || raw.trim();
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const CONTROL_AND_BIDI_TEST_RE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const CONTROL_AND_BIDI_REPLACE_RE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Open Redirect 방어용 내부 경로 화이트리스트 검증.
 * - 단일 선행 `/`로 시작하고 `//`, `/\`, 제어문자, 프로토콜 전환이 없는 동일 오리진 상대 경로만 허용합니다.
 */
export function sanitizeInternalPath(raw?: string | null, fallback = "/"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  if (CONTROL_AND_BIDI_TEST_RE.test(trimmed) || trimmed.includes("\\")) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "https://cnsu.internal");
    if (parsed.origin !== "https://cnsu.internal") return fallback;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * 업로드 파일명에서 BiDi 스푸핑 제어문자·경로 구분자를 제거합니다.
 */
export function sanitizeFileName(raw: string, fallback = "unnamed"): string {
  const cleaned = raw
    .replace(CONTROL_AND_BIDI_REPLACE_RE, "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .trim();
  return cleaned || fallback;
}

/**
 * 백엔드가 반환한 미디어(영상·이미지) URL을 안전하게 정규화합니다.
 * - `javascript:`, `vbscript:`, `data:image/svg+xml`, `//evil.com`, `/\evil.com` 등 위험 스킴은 차단(null)합니다.
 * - 백엔드 상대 경로(`/files/...`, `/api/...`)는 API_BASE_URL 오리진 기준으로 보정합니다.
 */
export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_AND_BIDI_TEST_RE.test(trimmed)) return null;

  if (trimmed.startsWith("/samples/")) {
    const safe = sanitizeInternalPath(trimmed, "");
    return safe.startsWith("/samples/") ? safe : null;
  }
  if (trimmed.startsWith("blob:")) {
    return trimmed;
  }
  if (trimmed.startsWith("data:")) {
    return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : null;
  }
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.includes("\\")) {
    return null;
  }
  if (trimmed.startsWith("/")) {
    const safePath = sanitizeInternalPath(trimmed, "");
    if (!safePath) return null;
    try {
      const origin = new URL(API_BASE_URL).origin;
      return `${origin}${safePath}`;
    } catch {
      return safePath;
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 내부 미디어 서명 URL(`/api/v1/files/...?...`)에서 일회성 HMAC 만료 쿼리(`?exp=...&sig=...`)를 제거해
 * 동일 파일 비교·동기화(사진 재서명 불일치 방지)에 사용할 정규 키를 반환합니다 (QA13 FE-P0-1).
 */
export function stripMediaSignatureQuery(url?: string | null): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/api/v1/files/")) {
    return trimmed.split(/[?#]/, 1)[0];
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname.startsWith("/api/v1/files/")) {
      return parsed.pathname;
    }
  } catch {
    // 상대 경로 또는 비-URL 문자열은 원형 유지
  }
  return trimmed;
}

/** 대학 홈페이지 쇼츠 배포 URL 단일 생성 규칙 (백엔드 PublicationService `/shorts/{requestId}`와 통일) */
export function buildPublicShareUrl(requestId: number): string {
  return `https://ipsi.cnsu.ac.kr/shorts/${requestId}`;
}

export function getNextPublicationId(publications: readonly { id: number }[]): number {
  return Math.max(300, ...publications.map((p) => p.id)) + 1;
}
