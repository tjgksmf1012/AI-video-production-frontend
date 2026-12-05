import { REQUEST_STATUS_META, type RequestStatus } from "@/types/domain";

/**
 * 시각적 긴급도(Signal-to-Noise)를 구분하는 상태 배지
 * - 미지의 백엔드 상태 문자열 폴백 지원 + KWCAG 2.2 명도 대비 4.5:1 이상 유지
 */
export function StatusBadge({
  status,
  extra,
}: {
  status: RequestStatus;
  extra?: string;
}) {
  const meta = REQUEST_STATUS_META[status] ?? {
    label: String(status ?? "확인 중"),
    dotColor: "#64748B",
  };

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
