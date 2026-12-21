/**
 * [공용 컴포넌트] 영상 제작 요청 상태 배지 (`StatusBadge`)
 *
 * - 대시보드(S02), 제작 현황 목록, 통합 검색(CommandPalette), 진행·검수 상세 화면 등
 *   포털 전반에서 요청의 현재 파이프라인 단계를 일관되게 표시한다.
 * - `REQUEST_STATUS_META` (`@/types/domain`)의 한글 라벨·점 색상·펄스 여부를 사용한다.
 */
import { REQUEST_STATUS_META, type RequestStatus } from "@/types/domain";

/**
 * 시각적 긴급도(Signal-to-Noise)에 따라 강조 수준을 단계화한 상태 배지
 *
 * - 1단계 경고(빨강 필): `FAILED`, `REJECTED` — 즉시 조치가 필요한 상태
 * - 2단계 주의(호박 필): `REVIEW_PENDING` — 검수자 의사결정을 기다리는 상태
 * - 3단계 진행(네이비 필): `GENERATING`, `PROPOSAL_READY`, `PUBLISH_SCHEDULED` — 활성/예정 작업
 * - 4단계 기본(배경 없음): `DRAFT`, `QUEUED`, `PUBLISH_PENDING`, `PUBLISHED`, `CANCELED` 등
 * - 백엔드에 새 상태 코드가 추가되어도 UI가 깨지지 않도록 미지 상태 폴백을 지원하며,
 *   모든 색상 조합은 KWCAG 2.2 명도 대비 4.5:1 이상을 유지한다.
 *
 * @param status 요청 파이프라인 상태 코드
 * @param extra 라벨 우측에 덧붙일 보조 지표 (예: 진행률 `"60%"`, 예약 일시 등)
 */
export function StatusBadge({
  status,
  extra,
}: {
  status: RequestStatus;
  extra?: string;
}) {
  // 정의되지 않은 상태 문자열이 내려와도 런타임 오류 없이 원문 문자열과 중립 회색 점으로 폴백
  const meta = REQUEST_STATUS_META[status] ?? {
    label: String(status ?? "확인 중"),
    dotColor: "#64748B",
  };

  // 긴급도에 따른 필(pill) 강조 스타일 결정
  const pillClass =
    status === "FAILED" || status === "REJECTED"
      ? "rounded-full bg-red-50 px-2.5 py-0.5 text-[#991B1B] ring-1 ring-red-200"
      : status === "REVIEW_PENDING"
        ? "rounded-full bg-amber-50 px-2.5 py-0.5 text-[#92400E] ring-1 ring-amber-200"
        : status === "GENERATING" || status === "PROPOSAL_READY" || status === "PUBLISH_SCHEDULED"
          ? "rounded-full bg-[#0F3D75]/[0.08] px-2.5 py-0.5 text-[#0F3D75] ring-1 ring-[#0F3D75]/20"
          : "text-[#111827]";

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[0.8125rem] font-semibold ${pillClass}`}
    >
      {/* 상태 점 인디케이터 (진행 중인 상태는 CSS dot-pulse 애니메이션 적용) */}
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${meta.pulse ? "dot-pulse" : ""}`}
        style={{ backgroundColor: meta.dotColor }}
      />
      <span>{meta.label}</span>
      {extra && <span className="tnum font-semibold">{extra}</span>}
    </span>
  );
}
