import Link from "next/link";

import { StatusBadge } from "@/components/requests/status-badge";
import type { RequestStatus } from "@/types/domain";

const SAMPLE_CARDS: { status: RequestStatus; count: number }[] = [
  { status: "QUEUED", count: 2 },
  { status: "GENERATING", count: 1 },
  { status: "REVIEW_PENDING", count: 3 },
  { status: "PUBLISHED", count: 12 },
];

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">S02. 메인 대시보드</h1>
          <p className="text-sm text-slate-500">
            상태별 요청 요약, 최근 요청 10건, 입시일정 자동트리거 예정 위젯 (C2 구현)
          </p>
        </div>
        <Link
          href="/requests/new"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          + 신규 요청 등록
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SAMPLE_CARDS.map((card) => (
          <Link
            key={card.status}
            href={`/requests?status=${card.status}`}
            className="rounded-xl border border-slate-200 bg-white p-5 transition hover:border-indigo-300"
          >
            <StatusBadge status={card.status} />
            <div className="mt-3 text-3xl font-bold text-slate-900">{card.count}건</div>
          </Link>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">빠른 화면 이동 (뼈대 검증용)</h2>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <Link href="/requests/1/progress" className="rounded-lg border px-3 py-1.5 hover:bg-slate-50">
            S05. 생성 진행상태 (#1)
          </Link>
          <Link href="/requests/1/review" className="rounded-lg border px-3 py-1.5 hover:bg-slate-50">
            S06. 검수/미리보기 (#1)
          </Link>
          <Link href="/requests/1/edit" className="rounded-lg border px-3 py-1.5 hover:bg-slate-50">
            S03. 임시저장/반려 수정 (#1)
          </Link>
        </div>
      </div>
    </div>
  );
}
