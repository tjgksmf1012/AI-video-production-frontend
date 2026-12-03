/**
 * KST(Asia/Seoul) 기준 날짜 계산 및 원화 우선 비용 포맷팅 유틸리티
 * - UTC(-9시간) 오차 없이 순수 달력 날짜(YYYY-MM-DD) 단위로 연산
 */

export const USD_TO_KRW = 1400;
export const EXCHANGE_RATE_LABEL = "추정 환율 1$=1,400원 기준";

/** 현재 시각 기준 KST YYYY-MM-DD */
export function getTodayKstStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** 현재 시각 기준 KST YYYY-MM-DDTHH:mm (datetime-local min 용) */
export function getNowKstDateTimeLocal(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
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

function parseDateParts(dateStr: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** 기준일자에서 offsetDays일 이전 날짜(YYYY-MM-DD) 반환 (음수는 0으로 보정) */
export function subtractDays(dateStr: string, offsetDays: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return "-";
  const safeOffset = Math.max(0, Math.floor(Number.isFinite(offsetDays) ? offsetDays : 0));
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - safeOffset));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 기준일자에서 offsetDays일 이후 날짜(YYYY-MM-DD) 반환 (음수는 0으로 보정) */
export function addDays(dateStr: string, offsetDays: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return getTodayKstStr();
  const safeOffset = Math.max(0, Math.floor(Number.isFinite(offsetDays) ? offsetDays : 0));
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + safeOffset));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

export function formatDDay(dateStr: string): string {
  const diff = diffDaysFromTodayKst(dateStr);
  if (diff === 0) return "D-DAY";
  return diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
}

/** 일관된 달러 표기 ($0.00 / 극소 금액 $0.003 등 3자리) */
export function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) {
    return `$${amount.toFixed(3)}`;
  }
  return `$${amount.toFixed(2)}`;
}

/** 원화 환산 수치 (0원은 0원, 100원 미만 소액은 10원 단위, 이상은 100원 단위 반올림) */
export function usdToKrwRounded(usd: number): number {
  if (usd <= 0) return 0;
  const raw = usd * USD_TO_KRW;
  if (raw < 100) return Math.max(10, Math.round(raw / 10) * 10);
  return Math.round(raw / 100) * 100;
}

/** 원화 우선 표기: 약 2,400원 / 0원 */
export function formatKrwApprox(usd: number): string {
  const krw = usdToKrwRounded(usd);
  if (krw === 0) return "0원";
  return `약 ${krw.toLocaleString("ko-KR")}원`;
}

/** 원화 우선 + 달러 보조 표기: 약 2,400원 ($1.69) */
export function formatKrwWithUsd(usd: number): string {
  if (usd <= 0) return "무료 ($0.00)";
  return `${formatKrwApprox(usd)} (${formatUsd(usd)})`;
}

export function formatUsdWithKrw(usd: number): string {
  return formatKrwWithUsd(usd);
}

/** 초(15/20/30)를 일관된 00:20 형식으로 포맷 */
export function formatDurationTimecode(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
