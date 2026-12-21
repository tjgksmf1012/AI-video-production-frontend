/**
 * [KST(Asia/Seoul) 날짜 연산 · 원화 우선 비용 · 영상 타임코드 포맷터]
 * - 역할: 입시 일정 D-Day 계산, 예약 배포 일시 기준값, AI API 비용의 원화/달러 병기,
 *   그리고 영상 썸네일·검수실 플레이어 타임코드 표시를 포털 전역에서 일관되게 처리합니다.
 * - 핵심 방어 원칙:
 *   1) 해외 브라우저/UTC 서버 환경에서도 자정 전후 날짜가 하루 밀리지 않도록 모든 기준 시각을
 *      `Asia/Seoul` 로케일(`en-CA` → `YYYY-MM-DD`)로 고정 추출합니다.
 *   2) 달력 가감 연산(`subtractDays`, `addDays`, `diffDaysFromTodayKst`)은 시간대 오프셋 영향을
 *      받지 않도록 순수 UTC 자정(`Date.UTC`) 기준으로 계산하며, 2월 30일 같은 존재하지 않는 날짜와
 *      4자리 연도(1000~9999) 범위 초과를 명시적으로 차단합니다.
 */

// ==========================================================================
// 1. 환율 상수 & KST Intl 포매터
// ==========================================================================
/** UI 원화 추정 표시용 고정 기준 환율 (실제 청구 금액이 아닌 예산 체감 참고용) */
export const USD_TO_KRW = 1400;
/** 비용 툴팁·하단 주석에 일관되게 노출할 기준 환율 안내 문구 */
export const EXCHANGE_RATE_LABEL = "추정 환율 1$=1,400원 기준";

/** `en-CA` 로케일은 ISO 표준 `YYYY-MM-DD` 형식을 반환하므로 문자열 파싱 없이 KST 날짜를 얻습니다. */
const KST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const KST_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// ==========================================================================
// 2. KST 현재 시각 조회 & 순수 달력 날짜 연산 (D-Day 포함)
// ==========================================================================
/** 현재 시각 기준 KST YYYY-MM-DD */
export function getTodayKstStr(): string {
  return KST_DATE_FORMATTER.format(new Date());
}

/** 현재 시각 기준 KST YYYY-MM-DDTHH:mm (datetime-local min 용) */
export function getNowKstDateTimeLocal(): string {
  const parts = KST_DATETIME_FORMATTER.formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  // 일부 엔진/ICU 버전에서 자정(00시)을 hour12: false일 때 "24"로 반환하므로 HTML datetime-local 규격에 맞춰 "00"으로 보정
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/** 현재 시각 기준 KST YYYY-MM-DD HH:mm */
export function formatKstNow(): string {
  return getNowKstDateTimeLocal().replace("T", " ");
}

/** 현재 시각 기준 KST HH:mm */
export function formatKstTimeOnly(): string {
  return getNowKstDateTimeLocal().slice(11, 16);
}

/** 현재 월 기준 KST YYYY-MM */
export function getCurrentKstMonthStr(): string {
  return getTodayKstStr().slice(0, 7);
}

/**
 * `YYYY-MM-DD` (또는 `YYYY-MM-DDTHH:mm` / `YYYY-MM-DD HH:mm`) 접두 문자열을 [연, 월, 일]로 엄격 파싱합니다.
 * `Date.UTC` 역검증을 통해 `2026-02-30`처럼 자동 롤오버되는 가짜 날짜를 null로 거부합니다.
 */
function parseDateParts(dateStr: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec((dateStr ?? "").trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const utc = new Date(Date.UTC(y, m - 1, d));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() + 1 !== m || utc.getUTCDate() !== d) {
    return null;
  }
  return [y, m, d];
}

/** 기준일자에서 offsetDays일 이전 날짜(YYYY-MM-DD) 반환 (음수는 0으로 보정, 4자리 연도 범위 초과 시 "-") */
export function subtractDays(dateStr: string, offsetDays: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return "-";
  const safeOffset = Math.max(0, Math.floor(Number.isFinite(offsetDays) ? offsetDays : 0));
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - safeOffset));
  if (!Number.isFinite(utc.getTime())) return "-";
  const y = utc.getUTCFullYear();
  if (y < 1000 || y > 9999) return "-";
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${String(y).padStart(4, "0")}-${m}-${d}`;
}

/** 기준일자에서 offsetDays일 이후 날짜(YYYY-MM-DD) 반환 (음수는 0으로 보정, 4자리 연도 범위 초과 시 오늘 날짜) */
export function addDays(dateStr: string, offsetDays: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return getTodayKstStr();
  const safeOffset = Math.max(0, Math.floor(Number.isFinite(offsetDays) ? offsetDays : 0));
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + safeOffset));
  if (!Number.isFinite(utc.getTime())) return getTodayKstStr();
  const y = utc.getUTCFullYear();
  if (y < 1000 || y > 9999) return getTodayKstStr();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${String(y).padStart(4, "0")}-${m}-${d}`;
}

/** 오늘(KST) 대비 목표 일자의 일수 차이 (양수: 남음, 0: 당일, 음수: 경과) */
export function diffDaysFromTodayKst(dateStr: string): number {
  const target = parseDateParts(dateStr);
  const today = parseDateParts(getTodayKstStr());
  if (!target || !today) return 0;
  const targetMs = Date.UTC(target[0], target[1] - 1, target[2]);
  const todayMs = Date.UTC(today[0], today[1] - 1, today[2]);
  return Math.round((targetMs - todayMs) / (1000 * 60 * 60 * 24));
}

/** 입시 일정 배지용 D-Day 문자열 생성 (`D-14`, `D-DAY`, `D+3`, 유효하지 않은 날짜는 `"-"`) */
export function formatDDay(dateStr: string): string {
  if (!parseDateParts(dateStr)) return "-";
  const diff = diffDaysFromTodayKst(dateStr);
  if (diff === 0) return "D-DAY";
  return diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
}

// ==========================================================================
// 3. 원화 우선 비용 포맷팅 (USD → KRW 환산 및 단위 반올림)
// ==========================================================================
/** 일관된 달러 표기 ($0.00 / 극소 금액 $0.003 등 3자리) */
export function formatUsd(amount: number | null | undefined): string {
  const n = Number(amount ?? 0);
  const safe = Number.isFinite(n) ? n : 0;
  // LLM 단건 호출($0.003 등)이 $0.00으로 뭉개져 보이지 않도록 1센트 미만 양수는 소수 3자리로 유지합니다.
  if (safe > 0 && safe < 0.01) {
    return `$${safe.toFixed(3)}`;
  }
  return `$${safe.toFixed(2)}`;
}

/** 원화 환산 수치 (0원은 0원, 100원 미만 소액은 10원 단위, 이상은 100원 단위 반올림) */
export function usdToKrwRounded(usd: number | null | undefined): number {
  const n = Number(usd ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const raw = n * USD_TO_KRW;
  // 유료 API 호출이 0원으로 오인되지 않도록 100원 미만 소액은 최소 10원 단위로 보정합니다.
  if (raw < 100) return Math.max(10, Math.round(raw / 10) * 10);
  return Math.round(raw / 100) * 100;
}

/** 원화 우선 표기: 약 2,400원 / 0원 */
export function formatKrwApprox(usd: number | null | undefined): string {
  const krw = usdToKrwRounded(usd);
  if (krw === 0) return "0원";
  return `약 ${krw.toLocaleString("ko-KR")}원`;
}

/** 원화 우선 + 달러 보조 표기: 약 2,400원 ($1.69) */
export function formatKrwWithUsd(usd: number | null | undefined): string {
  const n = Number(usd ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "무료 (0원)";
  return `${formatKrwApprox(n)} (${formatUsd(n)})`;
}

/** 기존 호출부 호환을 위한 `formatKrwWithUsd` 별칭 (항상 원화 우선 표기 원칙 유지) */
export function formatUsdWithKrw(usd: number | null | undefined): string {
  return formatKrwWithUsd(usd);
}

// ==========================================================================
// 4. 영상 타임코드 & UI 축약 날짜 표시 포매터
// ==========================================================================
/** 초(15/20/30 또는 소수점)를 일관된 00:20 형식으로 포맷 */
export function formatDurationTimecode(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 소수점 1자리 타임코드(00:19.8) 포맷 — 검수실 플레이어용 */
export function formatPreciseTimecode(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  // 부동소수점 오차(예: 1.9999999 * 10 → 19.99999)로 0.1초가 밀리지 않도록 미세 엡실론(1e-6)을 더해 내림
  const totalTenths = Math.floor(safe * 10 + 1e-6);
  const tenths = totalTenths % 10;
  const totalWholeSec = Math.floor(totalTenths / 10);
  const m = Math.floor(totalWholeSec / 60);
  const s = totalWholeSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${tenths}`;
}

/** 카드/리스트용 간결한 날짜 표기 (오늘 HH:mm / MM.DD / YYYY.MM.DD) */
export function formatShortDate(dateTimeStr: string): string {
  if (!dateTimeStr) return "-";
  const today = getTodayKstStr();
  if (dateTimeStr.startsWith(today)) {
    const time = dateTimeStr.slice(11, 16);
    return time ? `오늘 ${time}` : "오늘";
  }
  const y = dateTimeStr.slice(0, 4);
  const md = dateTimeStr.slice(5, 10).replace("-", ".");
  if (!md) return dateTimeStr;
  return y === today.slice(0, 4) ? md : `${y}.${md}`;
}

/** 연도 포함 일정 표기 (2026.12.10) */
export function formatScheduleDate(dateStr: string): string {
  if (!dateStr) return "-";
  return dateStr.slice(0, 10).replace(/-/g, ".");
}
