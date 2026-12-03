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

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
