/**
 * [안전 클립보드 복사 유틸리티 (HTTPS · 내부망 HTTP · 모달 내부 모두 지원)]
 * - 역할: 배포실의 공개 URL·임베드 코드 복사, 관리자 로그/코드 복사 등에 쓰이는 공용 헬퍼입니다.
 * - 동작 전략:
 *   1차) 보안 컨텍스트(HTTPS / localhost)에서는 표준 `navigator.clipboard.writeText` 사용
 *   2차) 대학 행정 내부망 HTTP 등 비보안 컨텍스트에서는 오프스크린 `textarea` + `execCommand("copy")` 폴백
 * - UX/접근성 배려:
 *   - Radix Dialog가 열린 상태에서도 포커스 트랩(`inert`/`aria-hidden`)에 가로막히지 않도록
 *     임시 `textarea`를 최상위 다이얼로그 안에 붙였다가 즉시 제거합니다.
 *   - 복사 직후 `prevActive`로 원래 버튼 초점을 복귀시키고, 실패 시 반드시 `false`를 반환합니다.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined" || !text) return false;

  // 1차 시도: 최신 Clipboard API (HTTPS 또는 localhost에서만 활성화됨)
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 권한 거부나 일시 오류 시 아래 레거시 폴백으로 안전하게 이어갑니다.
    }
  }

  // 2차 폴백: 숨겨진 readonly textarea를 임시 삽입해 선택 후 execCommand("copy") 수행
  const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]');
  // Radix Dialog 포커스 트랩(aria-hidden/inert) 내부에서도 textarea 선택·복사가 동작하도록 최상위 다이얼로그 안에 삽입
  const container = dialogs.length > 0 ? dialogs[dialogs.length - 1] : document.body;
  const textarea = document.createElement("textarea");
  try {
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    container.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    // iOS Safari 등에서 textarea.select()만으로 범위가 잡히지 않는 경우를 대비해 명시적 범위 지정
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    // 복사 전 포커스를 갖고 있던 트리거 버튼으로 초점을 되돌려 키보드 사용자 흐름을 유지합니다.
    if (prevActive && prevActive.isConnected) {
      prevActive.focus({ preventScroll: true });
    }
  }
}
