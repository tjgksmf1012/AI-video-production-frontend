/**
 * [공통 셸] 인증된 포털 라우트 그룹(`(portal)`) 레이아웃
 *
 * - 홈(S02), 제작 현황/스튜디오/진행/검수실, 배포 관리, 관리자 설정(S08) 등
 *   로그인이 필요한 모든 내부 화면을 `PortalShell`로 감싼다.
 * - 인증 가드(미로그인 시 `/login?next=...` 리다이렉트), 상단 GNB, 알림·작업 팝오버,
 *   통합 검색(`Ctrl+K`), 비밀번호 강제 변경 및 401 세션 만료 재로그인 모달이
 *   `PortalShell` 내부에서 일괄 제공된다.
 */
import type { ReactNode } from "react";

import { PortalShell } from "@/components/layout/portal-shell";

/** `(portal)` 하위 모든 페이지를 공통 포털 셸로 감싸 렌더링한다. */
export default function PortalLayout({ children }: { children: ReactNode }) {
  return <PortalShell>{children}</PortalShell>;
}
