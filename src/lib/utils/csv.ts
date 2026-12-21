/**
 * [안전 CSV 내보내기 유틸리티 (엑셀 수식 인젝션 방어 포함)]
 * - 역할: 관리자 화면(비용·감사 로그·제작 현황 통계 등)에서 표 데이터를
 *   한글 Excel에서 깨지지 않는 UTF-8 BOM CSV 파일로 내려받습니다.
 * - 보안 핵심:
 *   사용자가 입력한 제목·비고에 `=CMD(...)`, `+1+1`, `@SUM(...)` 등 엑셀 수식(Formula/DDE)
 *   접두사가 포함될 수 있으므로, 앞단 공백/제어문자까지 포함해 감지한 뒤 작은따옴표(`'`)로
 *   무력화(`neutralizeCsvCell`)하여 CSV Injection 공격을 차단합니다.
 */
import { sanitizeFileName } from "@/lib/config";

/**
 * 선행 공백·제어문자(\u0000-\u001F, \u007F) 뒤에 엑셀/스프레드시트가 수식·명령으로 해석하는
 * 위험 접두 문자(`=`, `+`, `-`, `@`, `\t`, `\r`, `|`)가 오는지 탐지하는 정규식.
 */
const FORMULA_PREFIX_RE = /^[\s\u0000-\u001F\u007F]*[=+\-@\t\r|]/;

/**
 * 단일 CSV 셀 값을 엑셀 수식 인젝션 방어 + RFC 4180 따옴표 이스케이프 규칙으로 안전 직렬화합니다.
 * - 위험 접두 문자 탐지 시 선두에 `'`를 붙여 텍스트로 강제 인식시킵니다.
 * - 쉼표/쌍따옴표/줄바꿈이 포함된 셀은 쌍따옴표로 감싸고 내부 `"`는 `""`로 이중 이스케이프합니다.
 */
export function neutralizeCsvCell(val: string | number): string {
  const raw = String(val ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * 헤더 배열과 2차원 행 데이터를 UTF-8 BOM(`\uFEFF`) CSV Blob으로 만들어 브라우저 다운로드를 실행합니다.
 * - `\uFEFF`(UTF-8 BOM): Windows Excel이 한글 CSV를 EUC-KR로 오인해 글자가 깨지는 현상을 방지합니다.
 * - `sanitizeFileName`: 운영체제 금지 문자·경로 구분자를 제거해 안전한 다운로드 파일명을 보장합니다.
 * - Blob URL은 브라우저가 다운로드 스트림을 여는 시간을 확보하기 위해 4초 뒤 회수(`revokeObjectURL`)합니다.
 */
export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const csv = [
    headers.map(neutralizeCsvCell).join(","),
    ...rows.map((r) => r.map(neutralizeCsvCell).join(",")),
  ].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFileName(filename, "export.csv");
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
