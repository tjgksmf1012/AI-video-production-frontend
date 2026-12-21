/**
 * 대외 공개 쇼츠 뷰어(`/shorts/[id]`)의 서버 컴포넌트 레이아웃 및 동적 OG/Twitter 메타데이터 생성기.
 *
 * - 연결 흐름: 수험생·학부모·외부 방문자가 카카오톡·문자·SNS 등으로 공유된 `/shorts/[id]` 링크를
 *   열거나 미리보기 크롤러가 접근할 때, 백엔드 공개 단건 API(`GET /public/publications/{id}`)를
 *   서버 사이드에서 조회해 학과·제목·썸네일 카드(OpenGraph / Twitter Card)를 동적으로 생성한다.
 * - 비로그인 접근 전용: 인증 토큰 없이 공개 게시된(PUBLISHED) 항목만 조회하며,
 *   미공개·존재하지 않는 ID·백엔드 타임아웃(2.5초) 시 학교 기본 입시 홍보영상 메타데이터로 안전하게 폴백한다.
 * - 핵심 안전·규정 규칙:
 *   1) `parsePositiveSafeId`로 비정상 ID 입력을 사전 차단해 경로 주입을 방지한다.
 *   2) `resolveSafeOgImageUrl`로 로컬 루프백 주소나 비-HTTP(S) 스킴을 걸러내 외부 크롤러 깨짐을 방지한다.
 *   3) `cleanPublicTitle`로 내부 관리용 태그를 제거하고, 2026 「AI 기본법」 제31조 고지를 설명에 포함한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

import {
  API_BASE_URL,
  cleanPublicTitle,
  PORTAL_META,
  resolveMediaUrl,
  USE_MOCK_API,
} from "@/lib/config";
import { parsePositiveSafeId } from "@/lib/utils/public-viewer";

// ==========================================================================
// 1. 기본 메타데이터 상수 및 SSR 안전한 URL 해석 헬퍼
// ==========================================================================

/** 백엔드 미응답·미공개 항목 시 사용할 기본 제목·설명·OG 썸네일 */
const DEFAULT_TITLE = `${PORTAL_META.universityName} 입시 홍보영상`;
const DEFAULT_DESC = `${PORTAL_META.universityName} ${PORTAL_META.departmentName} AI 기반 공식 입시 홍보영상 (2026 AI 기본법 제31조 고지)`;
const FALLBACK_OG_IMAGE = "/samples/campus/cnsu-campus-summer.jpg";

/**
 * OG/Twitter 미리보기 이미지 URL이 외부 SNS 크롤러에서 안전하게 로드될 수 있는지 검증한다.
 * - 상대 경로(`/...`) 또는 공개 `http(s)` URL만 허용하며, `localhost`/루프백 주소는
 *   외부 크롤러(카카오톡·네이버 등)가 접근할 수 없으므로 기본 캠퍼스 이미지로 폴백한다.
 */
function resolveSafeOgImageUrl(raw?: string | null): string {
  const resolved = resolveMediaUrl(raw);
  if (!resolved) return FALLBACK_OG_IMAGE;
  if (resolved.startsWith("/")) return resolved;
  if (!/^https?:\/\//i.test(resolved)) return FALLBACK_OG_IMAGE;
  try {
    const parsed = new URL(resolved);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
      return FALLBACK_OG_IMAGE;
    }
    return resolved;
  } catch {
    return FALLBACK_OG_IMAGE;
  }
}

/**
 * Next.js 서버 런타임에서 백엔드 API를 호출할 기본 주소를 결정한다.
 * - 컨테이너/프록시 환경에서는 내부망 전용 `INTERNAL_API_BASE_URL`을 최우선으로 사용하고,
 *   미설정 시 공개 `API_BASE_URL` → 로컬 개발 기본 백엔드 주소 순으로 폴백한다.
 */
function resolveServerApiBase(): string {
  const internal = (process.env.INTERNAL_API_BASE_URL || "").trim();
  if (/^https?:\/\//i.test(internal)) {
    return internal.replace(/\/+$/, "");
  }
  if (/^https?:\/\//i.test(API_BASE_URL)) {
    return API_BASE_URL.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:8080/api/v1";
}

// ==========================================================================
// 2. 동적 OpenGraph / Twitter 메타데이터 생성(generateMetadata)
// ==========================================================================

/**
 * 경로의 `[id]`에 해당하는 공개 영상 정보를 조회해 페이지 `<title>`, OG, Twitter 메타태그를 생성한다.
 * - 2.5초 `AbortController` 타임아웃을 걸어 백엔드 지연이 페이지 전체 TTFB를 막지 않도록 보호한다.
 * - 게시 내리기·제목 수정이 즉시 반영되도록 `cache: "no-store"`로 매 요청 최신 상태를 읽는다.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const fallback: Metadata = {
    title: { absolute: DEFAULT_TITLE },
    description: DEFAULT_DESC,
    openGraph: {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESC,
      type: "video.other",
      siteName: `${PORTAL_META.universityName} ${PORTAL_META.departmentName}`,
      images: [{ url: "/samples/campus/cnsu-campus-summer.jpg", alt: DEFAULT_TITLE }],
    },
    twitter: {
      card: "summary_large_image",
      title: DEFAULT_TITLE,
      description: DEFAULT_DESC,
      images: ["/samples/campus/cnsu-campus-summer.jpg"],
    },
  };

  // 목업 모드이거나 유효한 양의 정수 ID가 아니면 서버 조회 없이 기본 메타데이터 즉시 반환
  const safeId = parsePositiveSafeId(id);
  if (USE_MOCK_API || safeId === null) {
    return fallback;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${resolveServerApiBase()}/public/publications/${safeId}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return fallback;
      const data = (await res.json()) as {
        title?: string;
        dept?: string;
        durationSec?: number;
        thumbnailUrl?: string | null;
        thumbImageUrl?: string | null;
      };
      // 내부 관리용 접두어/태그를 제거해 대외 SNS 공유 카드에 자연스러운 제목만 노출
      const cleanTitle = cleanPublicTitle(data.title) || DEFAULT_TITLE;
      const fullTitle = `${cleanTitle} | ${PORTAL_META.universityName}`;
      const desc = data.dept
        ? `${PORTAL_META.universityName} ${data.dept} 공식 입시 홍보영상${data.durationSec ? ` (${data.durationSec}초)` : ""} · 2026 AI 기본법 고지`
        : DEFAULT_DESC;
      const ogImage = resolveSafeOgImageUrl(data.thumbnailUrl ?? data.thumbImageUrl);
      return {
        title: { absolute: fullTitle },
        description: desc,
        openGraph: {
          title: fullTitle,
          description: desc,
          type: "video.other",
          siteName: `${PORTAL_META.universityName} ${PORTAL_META.departmentName}`,
          images: [{ url: ogImage, alt: cleanTitle }],
        },
        twitter: {
          card: "summary_large_image",
          title: fullTitle,
          description: desc,
          images: [ogImage],
        },
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return fallback;
  }
}

// ==========================================================================
// 3. 공개 쇼츠 레이아웃 래퍼
// ==========================================================================

/** 포털 인증 셸(`(portal)`) 바깥의 독립 공개 레이아웃 — 자식 페이지를 그대로 렌더링한다. */
export default function PublicShortsLayout({ children }: { children: ReactNode }) {
  return children;
}
