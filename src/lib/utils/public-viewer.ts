/**
 * [공개 배포 영상 뷰어(`/shorts/[id]`) 전용 순수 유틸리티]
 * - 역할: 비로그인 외부 방문자(수험생·학부모·대학 홈페이지 임베드)에게 공개되는
 *   영상 뷰어 페이지의 URL/ID 보안 검증, 자막 싱크 선택, 키보드 단축키 가드,
 *   그리고 홈페이지 삽입용 `<iframe>` 임베드 코드 생성을 담당합니다.
 * - 특징: 브라우저 전역 상태에 의존하지 않는 순수 함수로 분리해 단위 테스트 가능성을 확보합니다.
 * - 연결: `src/app/shorts/[id]/page.tsx`, 배포실(`publish/page.tsx`)의 임베드 코드 복사 모달.
 */

/** 양의 안전 정수 요청 ID 파싱 (0, 음수, 소수, 선행 0, MAX_SAFE_INTEGER 초과 거부) */
export function parsePositiveSafeId(rawId: string): number | null {
  if (!/^[1-9]\d*$/.test(rawId)) return null;
  const n = Number(rawId);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** 외부 대표 링크 http(s) 스킴 검증 (javascript:, data: 등 XSS 프로토콜 차단) */
export function sanitizeExternalHttpUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** HTML 속성 전체 이스케이프 (&, <, >, ", ') — iframe `src`/`title` 속성 탈출 XSS 방지 */
export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 현재 재생 시점에 해당하는 자막 큐 선택.
 * - 정상 구간: `[startSec, endSec)` 반열린 구간 일치 큐 반환
 * - 영상 종료 시점(`currentSec >= last.startSec`): 1컷으로 되돌아가지 않고 마지막 자막 유지
 * - 컷 사이 미세 공백 구간: 현재 시각 직전에 시작된 가장 가까운 이전 자막을 역탐색해 깜빡임 방지
 */
export function selectActiveCue<T extends { startSec: number; endSec: number }>(
  cues: readonly T[],
  currentSec: number,
): T | null {
  if (!cues.length) return null;
  const exact = cues.find((c) => currentSec >= c.startSec && currentSec < c.endSec);
  if (exact) return exact;
  const last = cues[cues.length - 1];
  if (last && currentSec >= last.startSec) return last;
  if (currentSec < cues[0].startSec) return cues[0];
  for (let i = cues.length - 1; i >= 0; i--) {
    if (currentSec >= cues[i].startSec) return cues[i];
  }
  return cues[0];
}

/**
 * 공개 뷰어 전역 단축키(Space/M/C) 무시 판정:
 * - Ctrl/Cmd/Alt 수정키 조합(예: Ctrl+C 복사) 시 항상 무시
 * - 입력 폼·버튼·링크·선택 컨트롤 포커스 시 브라우저 기본 동작(버튼 Space 활성화 등) 존중
 */
export function shouldIgnoreViewerShortcut(
  e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "target">,
): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  const target = e.target as HTMLElement | null;
  if (!target) return false;
  if (target.isContentEditable) return true;
  // 버튼 내부의 아이콘/span이 실제 event.target인 경우까지 포착하기 위해 closest()로 조상 컨트롤을 검사합니다.
  if (
    typeof target.closest === "function" &&
    target.closest(
      "input, textarea, select, button, a, [role='button'], [role='link'], [role='menuitem'], [role='combobox'], [role='listbox']",
    )
  ) {
    return true;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A"
  );
}

/**
 * 대학 홈페이지/게시판 삽입용 안전 `<iframe>` 임베드 HTML 코드를 생성합니다.
 * - `origin`은 `sanitizeExternalHttpUrl`로 http(s) 검증 후 말미 슬래시를 제거하고,
 *   `src`·`title` 속성값은 모두 `escapeHtmlAttr`로 이스케이프해 속성 주입(XSS)을 차단합니다.
 * - 화면비에 따라 세로형(9:16 → 360×640) / 가로형(16:9 → 640×360) 표준 크기를 자동 지정합니다.
 */
export function buildPublicEmbedCode(
  origin: string,
  requestId: number,
  title: string,
  aspectRatio: string,
): string {
  const safeOrigin = sanitizeExternalHttpUrl(origin)?.replace(/\/+$/, "") ?? "https://admission-shorts-studio.vercel.app";
  const src = `${safeOrigin}/shorts/${requestId}?embed=1`;
  const isPortrait = aspectRatio === "9:16";
  const width = isPortrait ? 360 : 640;
  const height = isPortrait ? 640 : 360;
  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(title)}" width="${width}" height="${height}" style="border:0;border-radius:12px;overflow:hidden" loading="lazy" allowfullscreen></iframe>`;
}
