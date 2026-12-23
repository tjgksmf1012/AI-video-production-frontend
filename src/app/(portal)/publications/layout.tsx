/**
 * S07 완성 영상 보관함 화면(`/publications`)의 서버 컴포넌트 레이아웃.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** S07 완성 영상 보관함 화면 메타데이터 */
export const metadata: Metadata = { title: "완성 영상 보관함" };

/** S07 완성 영상 보관함 페이지의 자식 트리를 전달하는 래퍼 레이아웃 */
export default function PublicationsLayout({ children }: { children: ReactNode }) {
  return children;
}
