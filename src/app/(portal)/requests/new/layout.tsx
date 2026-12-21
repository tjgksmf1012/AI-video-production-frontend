/**
 * S03 새 영상 만들기(신규 요청 스튜디오) 화면(`/requests/new`)의 서버 컴포넌트 레이아웃.
 *
 * - 브라우저 탭 제목("새 영상 만들기")을 설정한다.
 * - `?duplicate=<id>`(기존 요청 복제) 등 신규 작성 진입 경로 전반에 공통 적용된다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** S03 신규 제작 요청 화면 메타데이터 */
export const metadata: Metadata = { title: "새 영상 만들기" };

/** S03 신규 요청 페이지의 자식 컴포넌트를 감싸는 기본 레이아웃 */
export default function NewRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
