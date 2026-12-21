/**
 * [단어 단위 LCS 텍스트 Diff 유틸리티 (검수실 버전 비교용)]
 * - 역할: 검수실(S05)에서 이전 버전(v1)과 수정 버전(v2) 자막 문구의 변경점을
 *   어절(공백 보존) 단위로 비교해 삭제·추가 하이라이트 조각을 생성합니다.
 * - 성능/안정성 설계:
 *   1) 앞/뒤의 동일한 공통 접두·접미 토큰을 먼저 도려내어 DP 테이블 크기를 최소화합니다.
 *   2) 중앙 변경 구간의 곱(`m * n`)이 `MAX_LCS_CELLS(100,000)`를 초과하면
 *      O(m*n) 메모리 폭주(OOM)·브라우저 프리징을 막기 위해 통블록 교체(removed → added)로 즉시 폴백합니다.
 */

// ==========================================================================
// 1. 타입 & OOM 방어 상한 상수
// ==========================================================================
/** Diff 결과의 단일 출력 세그먼트 (공백 토큰 포함) */
export interface DiffSegment {
  /** 변경 유형: 유지("same") | 신규 추가("added") | 이전 삭제("removed") */
  type: "same" | "added" | "removed";
  text: string;
}

/** LCS 2차원 DP 테이블 최대 셀 수(100,000) — 초대형 문자열 붙여넣기 시 브라우저 멈춤 차단 */
const MAX_LCS_CELLS = 100_000;

// ==========================================================================
// 2. 단어 단위 LCS Diff 알고리즘
// ==========================================================================
/**
 * 검수실 v1 ↔ v2 자막 비교를 위한 경량 단어 단위 Diff
 * - 공통 접두·접미 트리밍 + LCS 셀 상한(100,000)으로 초대형 입력 OOM/프리징 차단 (v2.25)
 */
export function diffWords(oldStr?: string | null, newStr?: string | null): DiffSegment[] {
  const safeOld = oldStr ?? "";
  const safeNew = newStr ?? "";
  if (safeOld === safeNew) {
    return safeOld.length > 0 ? [{ type: "same", text: safeOld }] : [];
  }
  // 공백을 캡처 그룹으로 분리해 원문 띄어쓰기·줄바꿈을 잃지 않고 그대로 복원합니다.
  const aFull = safeOld.split(/(\s+)/).filter((t) => t.length > 0);
  const bFull = safeNew.split(/(\s+)/).filter((t) => t.length > 0);

  // 1단계: 양쪽 앞부분이 완전히 일치하는 공통 접두(prefix) 길이 탐색
  let prefix = 0;
  const minLen = Math.min(aFull.length, bFull.length);
  while (prefix < minLen && aFull[prefix] === bFull[prefix]) {
    prefix++;
  }

  // 2단계: 접두 이후 양쪽 끝부분이 완전히 일치하는 공통 접미(suffix) 길이 탐색
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    aFull[aFull.length - 1 - suffix] === bFull[bFull.length - 1 - suffix]
  ) {
    suffix++;
  }

  // 실제로 서로 다른 중앙 구간만 잘라내어 LCS 계산량을 대폭 줄입니다.
  const a = aFull.slice(prefix, aFull.length - suffix);
  const b = bFull.slice(prefix, bFull.length - suffix);
  const m = a.length;
  const n = b.length;

  const out: DiffSegment[] = [];
  for (let p = 0; p < prefix; p++) {
    out.push({ type: "same", text: aFull[p] });
  }

  if (m === 0 && n === 0) {
    // 접두·접미만으로 전체가 커버되는 경우 중앙 Diff 생략
  } else if (m * n > MAX_LCS_CELLS) {
    // 회로 차단기: 중앙 구간이 너무 크면 정밀 LCS 대신 통째로 교체된 것으로 안전 처리
    if (m > 0) out.push({ type: "removed", text: a.join("") });
    if (n > 0) out.push({ type: "added", text: b.join("") });
  } else {
    // 3단계: 역방향 DP 테이블로 최장 공통 부분 수열(LCS) 길이 행렬 구축
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    // 4단계: DP 테이블을 정방향 역추적(backtrack)하며 same / removed / added 조각 생성
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        out.push({ type: "same", text: a[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ type: "removed", text: a[i] });
        i++;
      } else {
        out.push({ type: "added", text: b[j] });
        j++;
      }
    }
    while (i < m) out.push({ type: "removed", text: a[i++] });
    while (j < n) out.push({ type: "added", text: b[j++] });
  }

  for (let s = aFull.length - suffix; s < aFull.length; s++) {
    out.push({ type: "same", text: aFull[s] });
  }

  return out;
}

// ==========================================================================
// 3. 인라인 vs 상하 2줄 비교 전환 휴리스틱
// ==========================================================================
/**
 * 변경 비율이 35%를 넘거나 삭제·추가 교차가 잦은 경우(어순 변경 등)에는
 * 인라인 혼합 대신 상하 2줄 비교(이전 v1 / 현재 v2)로 가독성을 보장합니다. (BUG-06 수정)
 */
export function shouldUseTwoLineDiff(segments: DiffSegment[]): boolean {
  const words = segments.filter((s) => s.text.trim().length > 0);
  if (words.length === 0) return false;

  const changedCount = words.filter((s) => s.type !== "same").length;
  if (changedCount / words.length > 0.35) return true;

  // 삭제↔추가 블록 전환 횟수가 4회 이상이면 한 줄 인라인 표시가 읽기 어려워지므로 2줄 모드로 전환합니다.
  let changeBlocks = 0;
  let prevType: DiffSegment["type"] = "same";
  for (const w of words) {
    if (w.type !== "same" && w.type !== prevType) {
      changeBlocks++;
    }
    prevType = w.type;
  }
  return changeBlocks > 3;
}
