/**
 * 포털 런타임 환경 설정 및 URL·파일명 보안 정규화 유틸리티
 *
 * 역할:
 * - 프론트엔드 전역에서 공통으로 참조하는 백엔드 API 주소, Mock/Demo 동작 플래그,
 *   충남도립대학교 기관 메타정보를 단일 출처(Single Source of Truth)로 제공합니다.
 * - 로그인 리다이렉트, 파일 업로드, 백엔드 미디어 렌더링 과정에서 발생할 수 있는
 *   Open Redirect · BiDi 파일명 스푸핑 · 위험 URL 스킴(XSS) 공격을 차단하는 검증 함수를 제공합니다.
 *
 * 연결 구성:
 * - API 레이어(`src/lib/api/client.ts`, `src/lib/api/requests.ts`)
 * - 전역 상태 스토어(`AppStoreProvider`) 및 전체 포털 화면(S01~S08, 공개 `/shorts`)
 *
 * 환경 변수 규칙:
 * - `NEXT_PUBLIC_API_BASE_URL`: Spring Boot REST API 기본 주소 (운영 기본 `/api/v1`, 개발 기본 `http://localhost:8080/api/v1`)
 * - `NEXT_PUBLIC_USE_MOCK`: `"true"`를 명시할 때만 로컬 목업 스토어 동작 (기본값 `false` — Fail-Closed 실서버 연동)
 * - `NEXT_PUBLIC_DEMO_MODE`: 개발자 빠른 로그인 버튼 노출 여부 (`USE_MOCK_API`가 `true`일 때만 활성화, 실서비스 기본 `false`)
 */

// ==========================================================================
// 1. 런타임 환경 변수 및 API 연동 모드
// ==========================================================================

/** 환경 변수 미지정 시 기본 API 경로(운영은 리버스 프록시 상대 경로, 개발은 로컬 Spring 서버) */
const defaultApiBase =
  process.env.NODE_ENV === "production" ? "/api/v1" : "http://localhost:8080/api/v1";

/** 끝 슬래시(`/`)가 제거된 정규화 백엔드 REST API 베이스 URL */
export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || defaultApiBase
).replace(/\/+$/, "");

/** 로컬 목업 모드 활성화 여부 (`"true"`가 아니면 항상 실서버 연동) */
export const USE_MOCK_API = process.env.NEXT_PUBLIC_USE_MOCK === "true";

/** 개발자 빠른 역할 전환/데모 로그인 UI 노출 여부 (목업 모드와 데모 플래그가 모두 켜져야 활성화) */
export const IS_DEMO_MODE = USE_MOCK_API && process.env.NEXT_PUBLIC_DEMO_MODE === "true";

// ==========================================================================
// 2. 기관 메타정보 및 공개 노출 텍스트 정제
// ==========================================================================

/** 포털 푸터·엔딩카드·공개 쇼츠 안내 등에 표시되는 대학·담당 부서 고정 메타데이터 */
export const PORTAL_META = {
  universityName: "충남도립대학교",
  departmentName: "충남도립대학교",
  address: "충청남도 청양군 청양읍 학사길 55",
  phone: "041-635-6600",
  admissionUrl: "https://ipsi.cnsu.ac.kr",
  version: "v1.0.4",
} as const;

/** 양의 안전 정수 요청 ID 파싱 (0, 음수, 소수, 선행 0, MAX_SAFE_INTEGER 초과 거부) */
export function parsePositiveSafeId(rawId: string): number | null {
  if (!/^[1-9]\d*$/.test(rawId)) return null;
  const n = Number(rawId);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** 외부 링크 http(s) 스킴 검증 (javascript:, data: 등 XSS 프로토콜 차단) */
export function sanitizeExternalHttpUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * 외부 수험생·학부모 공개 화면(`/shorts`)에서 내부 QA/테스트 접두어를 안전하게 제거합니다.
 * - 예: `"[QA-12] 수시 1차 안내"` → `"수시 1차 안내"`
 * - 접두어를 제거한 뒤 빈 문자열이 되면 원본(trim)을 유지해 제목이 비어 보이지 않게 합니다.
 */
export function cleanPublicTitle(raw?: string | null): string {
  if (!raw) return "";
  return raw.replace(/^\s*\[(?:QA[^\]]*|TEST[^\]]*|SHOWCASE[^\]]*)\]\s*/gi, "").trim() || raw.trim();
}

// ==========================================================================
// 3. 보안 검증·정규화 유틸리티 (Open Redirect · BiDi · 위험 미디어 URL 차단)
// ==========================================================================

/** 안전한 래스터 이미지 Data URL 화이트리스트 (SVG는 내부 `<script>` 실행 위험이 있어 의도적으로 제외) */
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
/** ASCII 제어문자 및 유니코드 BiDi(양방향 텍스트 방향 강제, 예: RLO U+202E) 탐지용 정규식 */
const CONTROL_AND_BIDI_TEST_RE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
/** 제어문자 및 BiDi 문자를 일괄 치환 제거하기 위한 전역 플래그 버전 정규식 */
const CONTROL_AND_BIDI_REPLACE_RE = /[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Open Redirect 방어용 내부 경로 화이트리스트 검증 (로그인 `next` 파라미터 등).
 * - 단일 선행 `/`로 시작하고 `//`, `/\`, 백슬래시, 제어문자, 외부 오리진 전환이 없는 상대 경로만 허용합니다.
 * - 검증에 실패하면 안전한 기본 경로(`fallback`)로 되돌립니다.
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
    // 가상의 내부 오리진 기준으로 파싱해 프로토콜·호스트 탈출 시도가 없는지 이중 검증
    const parsed = new URL(trimmed, "https://cnsu.internal");
    if (parsed.origin !== "https://cnsu.internal") return fallback;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * 업로드 파일명에서 BiDi 확장자 스푸핑 제어문자 및 OS 경로 구분자(`\/:*?"<>|`)를 제거합니다.
 * - Presigned 업로드 요청 시 백엔드/스토리지 키 안전성을 확보하기 위해 호출됩니다.
 */
export function sanitizeFileName(raw: string, fallback = "unnamed"): string {
  const cleaned = raw
    .replace(CONTROL_AND_BIDI_REPLACE_RE, "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .trim();
  return cleaned || fallback;
}

/**
 * 백엔드가 반환한 미디어(영상·이미지·썸네일) URL을 브라우저 렌더링 전에 안전하게 정규화합니다.
 * - `javascript:`, `vbscript:`, `data:image/svg+xml`, `//evil.com`, `/\evil.com` 등 위험 스킴은 차단(`null`)합니다.
 * - 정적 캠퍼스 샘플(`/samples/...`)은 프론트엔드 상대 경로를 유지하고,
 *   백엔드 상대 경로(`/files/...`, `/api/...`)는 `API_BASE_URL` 오리진 기준으로 절대 URL을 보정합니다.
 */
export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_AND_BIDI_TEST_RE.test(trimmed)) return null;

  // 프론트엔드 public/samples 정적 자산은 백엔드 오리진을 붙이지 않고 그대로 사용
  if (trimmed.startsWith("/samples/")) {
    const safe = sanitizeInternalPath(trimmed, "");
    return safe.startsWith("/samples/") ? safe : null;
  }
  // 로컬 파일 선택 직후 생성된 브라우저 메모리 Object URL 허용
  if (trimmed.startsWith("blob:")) {
    return trimmed;
  }
  // Base64 인라인 이미지는 안전한 래스터 포맷만 허용(SVG XSS 차단)
  if (trimmed.startsWith("data:")) {
    return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : null;
  }
  // 프로토콜 상대 URL(`//`)이나 백슬래시 우회 경로 차단
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.includes("\\")) {
    return null;
  }
  if (trimmed.startsWith("/")) {
    const safePath = sanitizeInternalPath(trimmed, "");
    if (!safePath) return null;
    try {
      // 개발 환경 등 API 오리진이 다른 경우 백엔드 호스트를 붙여 이미지/영상 요청이 API 서버로 향하게 함
      const origin = new URL(API_BASE_URL).origin;
      return `${origin}${safePath}`;
    } catch {
      // 운영 환경처럼 API_BASE_URL이 상대 경로('/api/v1')이면 현재 호스트 상대 경로 그대로 사용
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
 * 요청 카드·목록·배포 미리보기용 대표 썸네일 URL을 결정합니다.
 * - 실제 생성된 영상 버전의 대표 프레임(`thumbnailUrl`)이 있으면 정적 입력 사진(`thumbImageUrl`)보다 우선 반환해
 *   대시보드·제작 현황·배포실이 실제 생성 결과를 일관되게 보여 주도록 합니다.
 */
export function resolveRequestThumbnailUrl(req: {
  currentVersion?: number;
  thumbImageUrl?: string | null;
  versions?: ReadonlyArray<{ version: number; thumbnailUrl?: string | null }>;
}): string | null {
  const versions = req.versions ?? [];
  const activeVer =
    versions.find((v) => v.version === req.currentVersion && v.thumbnailUrl) ??
    [...versions].reverse().find((v) => Boolean(v.thumbnailUrl));
  return activeVer?.thumbnailUrl || req.thumbImageUrl || null;
}

// ==========================================================================
// 4. 미디어 서명 키 정규화 및 배포 URL·ID 유틸리티
// ==========================================================================

/**
 * 내부 미디어 서명 URL(`/api/v1/files/...?...`)에서 일회성 HMAC 만료 쿼리(`?exp=...&sig=...`)를 제거해
 * 동일 파일 비교·동기화(사진 재서명 불일치 방지)에 사용할 정규 키를 반환합니다 (QA13 FE-P0-1).
 * - 백엔드는 조회할 때마다 새 만료 시각/서명을 발급하므로 전체 URL 문자열로 비교하면 같은 사진도 변경된 것으로 오판합니다.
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

/** 대학 홈페이지 쇼츠 배포 URL 단일 생성 규칙 (백엔드 `PublicationService` `/shorts/{requestId}`와 통일) */
export function buildPublicShareUrl(requestId: number): string {
  return `https://ipsi.cnsu.ac.kr/shorts/${requestId}`;
}

/** 로컬 목업/낙관적 생성 시 기존 배포 이력 ID와 충돌하지 않는 다음 시퀀스 ID(최소 301)를 계산합니다. */
export function getNextPublicationId(publications: readonly { id: number }[]): number {
  return Math.max(300, ...publications.map((p) => p.id)) + 1;
}
