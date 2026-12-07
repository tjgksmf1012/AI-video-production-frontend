/**
 * HTTPS 및 대학 내부망 HTTP 환경 모두에서 안전하게 동작하는 클립보드 복사 유틸리티
 * - 1차: navigator.clipboard.writeText
 * - 2차: 숨겨진 textarea + document.execCommand("copy") 폴백
 * - 실패 시 거짓 성공 대신 false를 반환해 호출부가 경고 메시지를 안내하도록 보장
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined" || !text) return false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }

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
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    if (prevActive && prevActive.isConnected) {
      prevActive.focus({ preventScroll: true });
    }
  }
}
