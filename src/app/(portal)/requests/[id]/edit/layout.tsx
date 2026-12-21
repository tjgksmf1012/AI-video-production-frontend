/**
 * S03 영상 요청 수정 스튜디오 화면(`/requests/[id]/edit`)의 서버 컴포넌트 레이아웃.
 *
 * - 임시저장(DRAFT), 시안 선택 대기(PROPOSAL_READY), 검수 반려(REJECTED) 상태의
 *   요청을 이어서 편집하거나 재제출하는 페이지의 브라우저 제목을 지정한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** S03 영상 요청 수정 화면 메타데이터 */
export const metadata: Metadata = { title: "영상 요청 수정" };

/** 영상 요청 수정 페이지의 자식 트리를 그대로 렌더링하는 래퍼 레이아웃 */
export default function EditRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
