/**
 * [화면 S01] 로그인 전용 라우트 그룹 레이아웃
 *
 * - `(auth)` 라우트 그룹에 속해 있어 인증 후 공통 셸(`PortalShell`)을 적용하지 않고
 *   독립된 전체 화면 로그인 레이아웃을 렌더링한다.
 * - 브라우저 탭 제목을 루트 레이아웃의 title 템플릿과 조합해 `"로그인 | ..."` 형태로 지정한다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "로그인" };

/** 로그인 페이지(`page.tsx`)를 별도 래퍼 DOM 없이 그대로 전달한다. */
export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
