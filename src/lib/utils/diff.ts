export interface DiffSegment {
  type: "same" | "added" | "removed";
  text: string;
}

/**
 * 검수실 v1 ↔ v2 자막 비교를 위한 경량 단어 단위 Diff
 */
export function diffWords(oldStr: string, newStr: string): DiffSegment[] {
  const a = oldStr.split(/(\s+)/).filter((t) => t.length > 0);
  const b = newStr.split(/(\s+)/).filter((t) => t.length > 0);
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffSegment[] = [];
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
