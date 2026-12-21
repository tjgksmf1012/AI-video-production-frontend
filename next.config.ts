/**
 * Next.js 빌드·런타임 및 HTTP 보안 헤더 설정 파일
 *
 * 역할:
 * - 충남도립대학교 AI 홍보영상 제작 포털의 전역 HTTP 응답 보안 정책(CSP, HSTS, 클릭재킹 방어 등)과
 *   Next.js 이미지/서버 헤더 동작을 정의합니다.
 *
 * 보안 구역 분리 원칙:
 * 1. 내부 포털 전 경로(`/`, `/login`, `/requests/*`, `/review/*`, `/admin/*` 등):
 *    - `X-Frame-Options: DENY` + CSP `frame-ancestors 'none'`으로 외부 iframe 삽입(클릭재킹)을 원천 차단합니다.
 * 2. 수험생·학부모 공개 영상 뷰어(`/shorts/*`):
 *    - 대학 공식 홈페이지(`*.cnsu.ac.kr`) 및 동일 오리진에서 쇼츠 플레이어를 iframe으로 임베드할 수 있도록
 *      `frame-ancestors`만 예외적으로 완화하고 나머지 보안 헤더는 동일하게 유지합니다.
 *
 * 참조 환경 변수:
 * - `NEXT_PUBLIC_API_BASE_URL`: 백엔드 API 오리진(개발/교차 오리진 배포 시 CSP 허용 목록에 자동 반영)
 * - `NEXT_PUBLIC_UPLOAD_ORIGIN`: S3/MinIO 등 Presigned URL 직접 업로드 대상 스토리지 오리진
 */
import type { NextConfig } from "next";

// ==========================================================================
// 1. 실행 환경 및 허용 오리진(API · 스토리지 업로드) 계산
// ==========================================================================

/** 개발 서버(`next dev`) 여부 — 개발 환경에서만 HMR용 CSP 완화와 로컬 포트 접속을 허용 */
const isDev = process.env.NODE_ENV !== "production";

/**
 * 백엔드 API 오리진 추출 (CSP `img-src`, `media-src`, `connect-src`에 조건부 포함).
 * - 운영 환경에서 리버스 프록시 상대 경로(`/api/v1`)를 쓰면 `'self'`로 이미 허용되므로 빈 문자열을 반환합니다.
 */
const apiOrigin = (() => {
  const raw = (process.env.NEXT_PUBLIC_API_BASE_URL ?? (isDev ? "http://localhost:8080/api/v1" : "")).trim();
  // 상대 프록시 경로('/api/v1') 또는 미설정 운영 환경에서는 'self'가 포괄하므로 운영 CSP에 localhost:8080을 넣지 않음
  if (!raw || raw.startsWith("/")) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return isDev ? "http://localhost:8080" : "";
  }
})();

/**
 * 브라우저가 Presigned PUT으로 사진을 직접 올리는 외부 오브젝트 스토리지(S3/MinIO) 오리진.
 * - 운영 CSP `connect-src`에 명시적으로 추가해 업로드 요청이 차단되지 않도록 합니다.
 */
const uploadOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_UPLOAD_ORIGIN?.trim();
  if (!raw || raw.startsWith("/")) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
})();

// ==========================================================================
// 2. Content-Security-Policy (CSP) 지시어 조립
// ==========================================================================

/** 이미지 허용 출처: 자체 호스트, Base64 미리보기(`data:`), 로컬 파일 미리보기(`blob:`), HTTPS, 백엔드 API */
const imgSrc = ["'self'", "data:", "blob:", "https:", apiOrigin].filter(Boolean).join(" ");
/** 영상/오디오 허용 출처: 자체 호스트, 로컬 미디어(`blob:`), HTTPS, 백엔드 서명 스트리밍 API */
const mediaSrc = ["'self'", "blob:", "https:", apiOrigin].filter(Boolean).join(" ");
/** 개발 환경 fetch/XHR 허용 출처: 로컬 백엔드 및 개발 툴 포트 접속 허용 */
const devConnectSrc = ["'self'", "https:", "http://localhost:*", "http://127.0.0.1:*", apiOrigin]
  .filter(Boolean)
  .join(" ");
/** 운영 환경 fetch/XHR 허용 출처: 동일 오리진 + 명시된 API/업로드 오리진만 허용(최소 권한) */
const prodConnectSrc = ["'self'", apiOrigin, uploadOrigin].filter(Boolean).join(" ");

/**
 * 모든 페이지에 공통 적용되는 기본 CSP 지시어 목록
 * - `script-src`: 개발 환경만 Next.js Fast Refresh/소스맵용 `'unsafe-eval'` 허용, 운영은 제거
 * - `object-src 'none'`: Flash/ActiveX 등 플러그인 실행 원천 차단
 * - `base-uri 'self'` / `form-action 'self'`: `<base>` 태그 하이재킹 및 외부 폼 탈취 차단
 */
const baseCspDirectives = [
  "default-src 'self'",
  isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src ${imgSrc}`,
  `media-src ${mediaSrc}`,
  isDev ? `connect-src ${devConnectSrc}` : `connect-src ${prodConnectSrc}`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

/** 내부 포털 전용 CSP: 어떤 사이트에서도 iframe으로 감싸지 못하게 차단 (`frame-ancestors 'none'`) */
const portalCsp = [...baseCspDirectives, "frame-ancestors 'none'"].join("; ");
/** 공개 쇼츠 뷰어(`/shorts/*`) 전용 CSP: 충남도립대학교 공식 도메인에서의 iframe 임베드만 허용 */
const publicShortsCsp = [
  ...baseCspDirectives,
  "frame-ancestors 'self' https://cnsu.ac.kr https://*.cnsu.ac.kr",
].join("; ");

// ==========================================================================
// 3. 공통 HTTP 보안 응답 헤더
// ==========================================================================

/**
 * 내부 포털과 공개 뷰어 모두에 부착하는 공통 보안 헤더
 * - `X-Content-Type-Options: nosniff`: 브라우저의 MIME 타입 추측(Sniffing)에 의한 스크립트 실행 방지
 * - `Referrer-Policy`: 외부 링크 이동 시 상세 URL 경로(요청 ID 등)가 노출되지 않도록 오리진만 전송
 * - `Permissions-Policy`: 포털이 사용하지 않는 카메라·마이크·위치·결제 브라우저 API 전면 비활성화
 * - `Strict-Transport-Security`(운영 전용): 1년간 HTTPS 강제 접속(서브도메인 포함)
 */
const commonSecurityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  ...(!isDev
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

// ==========================================================================
// 4. Next.js 애플리케이션 설정 및 경로별 보안 헤더 매핑
// ==========================================================================

const nextConfig: NextConfig = {
  // 응답 헤더에서 `X-Powered-By: Next.js` 제거(프레임워크 버전 정보 노출 최소화)
  poweredByHeader: false,
  images: {
    // 서명된 백엔드 미디어 URL 및 정적 캠퍼스 이미지를 Next 이미지 프록시 없이 원본 그대로 렌더링
    unoptimized: true,
  },
  async headers() {
    return [
      {
        // 로그인·포털·관리자 전 경로(`/shorts` 및 `/shorts/*` 제외): 클릭재킹 원천 차단 (X-Frame-Options: DENY + frame-ancestors 'none')
        source: "/((?!shorts(?:/|$)).*)",
        headers: [
          { key: "Content-Security-Policy", value: portalCsp },
          { key: "X-Frame-Options", value: "DENY" },
          ...commonSecurityHeaders,
        ],
      },
      {
        // 공개 배포 영상 뷰어(/shorts/[id]): 충남도립대 홈페이지(*.cnsu.ac.kr) 및 동일 오리진 iframe 임베드 허용
        source: "/shorts/:path*",
        headers: [
          { key: "Content-Security-Policy", value: publicShortsCsp },
          ...commonSecurityHeaders,
        ],
      },
    ];
  },
};

export default nextConfig;
