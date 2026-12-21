/**
 * S06 영상 검수실(`/requests/[id]/review`) 라우트 전용 Next.js 레이아웃 래퍼.
 *
 * - 상위 포털 레이아웃(`(portal)/layout.tsx`)의 title 템플릿과 결합해 초기 문서 제목을
 *   `"검수실"`로 설정한다.
 * - 실제 요청 영상의 제목·역할(요청자 `"영상 확인"` vs 검수자/관리자 `"검수실"`)·오류 상태에
 *   맞춘 동적 제목 갱신은 클라이언트 페이지(`review/page.tsx`)의 `document.title` 이펙트가
 *   이어받아 처리한다.
 * - 별도의 DOM 래퍼 없이 `children`만 그대로 통과시켜 포털 공통 레이아웃 구조를 유지한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** 검수실 진입 시점의 기본 브라우저 탭 제목 메타데이터 */
export const metadata: Metadata = { title: "검수실" };

/** 검수실 페이지 컴포넌트를 포털 레이아웃 내부에 그대로 렌더링하는 패스스루 레이아웃 */
export default function ReviewRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
