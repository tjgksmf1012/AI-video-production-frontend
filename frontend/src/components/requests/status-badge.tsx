import { REQUEST_STATUS_META, type RequestStatus } from "@/types/domain";

export function StatusBadge({
  status,
  extra,
}: {
  status: RequestStatus;
  extra?: string;
}) {
  const meta = REQUEST_STATUS_META[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-[#111418]">
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${meta.pulse ? "dot-pulse" : ""}`}
        style={{ backgroundColor: meta.dotColor }}
      />
      <span>{meta.label}</span>
      {extra && <span className="tnum font-medium text-[#525965]">{extra}</span>}
    </span>
  );
}
