import { PIPELINE_STEPS } from "@/types/domain";

export default async function RequestProgressPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          S05. AI 생성 진행상태 모니터링 (#{id})
        </h1>
        <p className="text-sm text-slate-500">
          5단계 파이프라인 스텝바, 5초 주기 자동 폴링, 예상 완료시간, 누적 생성 비용, 단계 로그, 관리자 재시도 (C5 구현)
        </p>
      </div>

      <ol className="grid grid-cols-1 gap-3 md:grid-cols-5">
        {PIPELINE_STEPS.map((step) => (
          <li
            key={step.key}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="text-xs font-semibold text-indigo-600">{step.key}</div>
            <div className="mt-1 text-sm font-bold text-slate-900">{step.label}</div>
            <div className="mt-1 text-xs text-slate-500">{step.description}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
