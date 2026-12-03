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
