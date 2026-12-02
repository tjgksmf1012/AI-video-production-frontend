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
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111315]">
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.pulse ? "dot-pulse" : ""}`}
        style={{ backgroundColor: meta.dotColor }}
      />
      <span>{meta.label}</span>
      {extra && <span className="tnum text-[#525866]">{extra}</span>}
    </span>
  );
}
