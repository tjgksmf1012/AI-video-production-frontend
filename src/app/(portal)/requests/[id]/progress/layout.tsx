/**
 * S05 제작 진행 현황 화면(`/requests/[id]/progress`)의 서버 컴포넌트 레이아웃.
 *
 * - 5단계 AI 영상 파이프라인(대본·영상 클립·음성·자막·최종 합성)의 실시간 진행 상태와
 *   단계별 비용·로그를 확인하는 화면의 브라우저 제목을 지정한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** S05 제작 진행 현황 화면 메타데이터 */
export const metadata: Metadata = { title: "제작 진행 현황" };

/** S05 진행 현황 페이지의 자식 컴포넌트를 감싸는 래퍼 레이아웃 */
export default function ProgressRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
