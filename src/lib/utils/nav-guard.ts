/**
 * [클라이언트 미저장 이탈 방지 내비게이션 가드]
 * - 역할: 제작 스튜디오(S02) 작성 초안이나 검수실(S05) 자막 수정본 등 저장되지 않은 변경사항이
 *   있을 때, 상단 메뉴·버튼의 프로그래밍 이동(`router.push`)을 가로채어 사용자 확인창으로 연결합니다.
 * - 연결:
 *   - 발신측: 상단 헤더/사이드바 내비게이션 컴포넌트에서 이동 직전 `canNavigateTo(href)` 호출
 *   - 수신측: 편집 중인 페이지가 `window.addEventListener(BEFORE_NAVIGATE_EVENT, ...)`를 등록하고,
 *     미저장 상태이면 `event.preventDefault()` 호출 후 이탈 확인 다이얼로그를 띄웁니다.
 */

/** 전역 `window`에 디스패치되는 취소 가능(`cancelable: true`) 이탈 예고 커스텀 이벤트 이름 */
export const BEFORE_NAVIGATE_EVENT = "cnsu:before-navigate";

/**
 * 프로그래밍 방식 router.push() 실행 전 현재 화면의 미저장 이탈 방지 가드(검수실 자막, 스튜디오 작성본 등)를 확인합니다.
 * 리스너가 event.preventDefault()를 호출하면 false를 반환해 이동을 보류하고 확인 다이얼로그에 위임합니다.
 */
export function canNavigateTo(href: string): boolean {
  if (typeof window === "undefined") return true;
  const ev = new CustomEvent<{ href: string }>(BEFORE_NAVIGATE_EVENT, {
    detail: { href },
    cancelable: true,
  });
  window.dispatchEvent(ev);
  return !ev.defaultPrevented;
}
