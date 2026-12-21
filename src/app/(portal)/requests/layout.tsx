/**
 * S04 제작 현황(요청 목록) 화면(`/requests`)의 서버 컴포넌트 레이아웃.
 *
 * - Next.js 메타데이터로 브라우저 탭 제목("제작 현황")을 지정한다.
 * - 하위 `page.tsx`에서 역할별 열람 범위(요청자 본인·학과 / 검수자·관리자 전체)와
 *   URL 쿼리 기반 필터·정렬·페이지네이션을 처리한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** 브라우저 탭 및 상위 레이아웃 제목 템플릿에 주입되는 페이지 제목 */
export const metadata: Metadata = { title: "제작 현황" };

/** S04 제작 현황 페이지의 자식 트리를 그대로 전달하는 래퍼 레이아웃 */
export default function RequestsLayout({ children }: { children: ReactNode }) {
  return children;
}
