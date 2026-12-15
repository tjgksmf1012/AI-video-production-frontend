export interface DiffSegment {
  type: "same" | "added" | "removed";
  text: string;
}

const MAX_LCS_CELLS = 100_000;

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
  const aFull = safeOld.split(/(\s+)/).filter((t) => t.length > 0);
  const bFull = safeNew.split(/(\s+)/).filter((t) => t.length > 0);

  let prefix = 0;
  const minLen = Math.min(aFull.length, bFull.length);
  while (prefix < minLen && aFull[prefix] === bFull[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    aFull[aFull.length - 1 - suffix] === bFull[bFull.length - 1 - suffix]
  ) {
    suffix++;
  }

  const a = aFull.slice(prefix, aFull.length - suffix);
  const b = bFull.slice(prefix, bFull.length - suffix);
  const m = a.length;
  const n = b.length;

  const out: DiffSegment[] = [];
  for (let p = 0; p < prefix; p++) {
    out.push({ type: "same", text: aFull[p] });
  }

  if (m === 0 && n === 0) {
    // prefix + suffix covers everything
  } else if (m * n > MAX_LCS_CELLS) {
    if (m > 0) out.push({ type: "removed", text: a.join("") });
    if (n > 0) out.push({ type: "added", text: b.join("") });
  } else {
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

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

/**
 * 변경 비율이 35%를 넘거나 삭제·추가 교차가 잦은 경우(어순 변경 등)에는
 * 인라인 혼합 대신 상하 2줄 비교(이전 v1 / 현재 v2)로 가독성을 보장합니다. (BUG-06 수정)
 */
export function shouldUseTwoLineDiff(segments: DiffSegment[]): boolean {
  const words = segments.filter((s) => s.text.trim().length > 0);
  if (words.length === 0) return false;

  const changedCount = words.filter((s) => s.type !== "same").length;
  if (changedCount / words.length > 0.35) return true;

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
