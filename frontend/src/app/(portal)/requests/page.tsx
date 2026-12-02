import { REQUEST_STATUS_META, type RequestStatus } from "@/types/domain";
import { StatusBadge } from "@/components/requests/status-badge";

const ALL_STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];

export default function RequestsAndTriggersPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          S04. 요청현황 / 자동트리거 관리
        </h1>
        <p className="text-sm text-slate-500">
          탭 1: 전체 9개 상태 필터·검색·취소 / 탭 2(관리자): 입시일정 기반 D-n 자동트리거 규칙 CRUD·토글 (C4 구현)
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {ALL_STATUSES.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </div>

      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-500">
        TODO(C4): 요청 목록 테이블 + 관리자 자동트리거 탭 구현 예정
      </div>
    </div>
  );
}
