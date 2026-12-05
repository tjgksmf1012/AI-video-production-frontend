/**
 * 포털 런타임 환경 설정
 * - NEXT_PUBLIC_API_BASE_URL: Spring Boot REST API 기본 주소 (기본 http://localhost:8080/api/v1)
 * - NEXT_PUBLIC_USE_MOCK: "false"로 지정하면 실제 Spring Boot 백엔드로 통신, 그 외에는 단독 미리보기 스토어 동작
 * - NEXT_PUBLIC_DEMO_MODE: 개발자 빠른 로그인 버튼 노출 여부 (실서비스 기본 false)
 */
export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080/api/v1"
).replace(/\/+$/, "");

export const USE_MOCK_API = process.env.NEXT_PUBLIC_USE_MOCK !== "false";

export const IS_DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const PORTAL_META = {
  universityName: "충남도립대학교",
  departmentName: "입학홍보처",
  address: "충청남도 청양군 청양읍 학사길 55",
  phone: "041-635-6600",
  version: "v1.0",
} as const;

/**
 * 백엔드가 로컬 파일 경로(`/files/...`, `/api/...`)를 반환하더라도 프론트 호스트(`localhost:3000`)가 아닌
 * 백엔드 오리진(`http://localhost:8080`) 기준으로 안전하게 재생·표시할 수 있도록 보정합니다.
 */
export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("/samples/")
  ) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    try {
      const origin = new URL(API_BASE_URL).origin;
      return `${origin}${trimmed}`;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

/** 대학 홈페이지 쇼츠 배포 URL 단일 생성 규칙 (미리보기·실제 저장 모두 동일 규칙 사용) */
export function buildPublicShareUrl(publicationId: number): string {
  return `https://ipsi.cnsu.ac.kr/shorts/v/${publicationId}`;
}

export function getNextPublicationId(publications: readonly { id: number }[]): number {
  return Math.max(300, ...publications.map((p) => p.id)) + 1;
}
