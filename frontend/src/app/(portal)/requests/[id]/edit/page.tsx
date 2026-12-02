export default async function EditRequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">
        S03. 콘텐츠 요청 수정 / 재제출 (#{id})
      </h1>
      <p className="text-sm text-slate-500">
        임시저장(DRAFT) 이어쓰기 또는 반려(REJECTED) 건 이전 반려사유 확인 후 수정·재제출 (C3 구현)
      </p>
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-500">
        TODO(C3): GET /api/v1/requests/{id} 조회 후 S03 공용 폼 재사용
      </div>
    </div>
  );
}
