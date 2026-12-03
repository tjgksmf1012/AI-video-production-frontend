import { REQUEST_STATUS_META, type RequestStatus } from "@/types/domain";

/**
 * 시각적 긴급도(Signal-to-Noise)를 구분하는 상태 배지
 * - 즉시 조치가 필요한 상태(실패/반려/검수대기/진행중): 연한 시맨틱 배경 필 강조
 * - 완료·수동·취소 상태: 차분한 점 + 텍스트 유지
 */
export function StatusBadge({
  status,
  extra,
}: {
  status: RequestStatus;
  extra?: string;
}) {
  const meta = REQUEST_STATUS_META[status];

  const pillClass =
    status === "FAILED" || status === "REJECTED"
      ? "rounded-full bg-red-50 px-2.5 py-0.5 text-[#B91C1C] ring-1 ring-red-200/80"
      : status === "REVIEW_PENDING"
        ? "rounded-full bg-amber-50 px-2.5 py-0.5 text-[#92400E] ring-1 ring-amber-200/80"
        : status === "GENERATING" || status === "PROPOSAL_READY" || status === "PUBLISH_SCHEDULED"
          ? "rounded-full bg-[#0F3D75]/[0.08] px-2.5 py-0.5 text-[#0F3D75] ring-1 ring-[#0F3D75]/20"
          : "text-[#111827]";

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold ${pillClass}`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${meta.pulse ? "dot-pulse" : ""}`}
        style={{ backgroundColor: meta.dotColor }}
      />
      <span>{meta.label}</span>
      {extra && <span className="tnum font-medium opacity-75">{extra}</span>}
    </span>
  );
}
