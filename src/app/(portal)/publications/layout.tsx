/**
 * S07 배포 관리 화면(`/publications`)의 서버 컴포넌트 레이아웃.
 *
 * - 관리자(ADMIN)의 홈페이지 즉시·예약 배포 실행/취소/게시 내리기 및
 *   검수자(REVIEWER)의 열람 전용 배포 현황 확인 페이지 제목을 지정한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** S07 배포 관리 화면 메타데이터 */
export const metadata: Metadata = { title: "배포 관리" };

/** S07 배포 관리 페이지의 자식 트리를 전달하는 래퍼 레이아웃 */
export default function PublicationsLayout({ children }: { children: ReactNode }) {
  return children;
}
