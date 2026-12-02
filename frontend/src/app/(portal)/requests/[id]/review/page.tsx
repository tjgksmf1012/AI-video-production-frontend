export default async function RequestReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          S06. 콘텐츠 검수 / 미리보기 (#{id})
        </h1>
        <p className="text-sm text-slate-500">
          16:9 플레이어, 자막 타임라인 동기화·빠른 오타 교정($0 FFmpeg 재합성), 승인/반려(사유 필수), 부분 재생성, 버전·비용 표시 (C6 구현)
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="aspect-video rounded-xl border border-slate-200 bg-slate-900 p-6 text-sm text-slate-300 lg:col-span-7">
          16:9 HTML5 Video Player 영역 (WebVTT + HTTP Range 탐색)
        </div>
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500 lg:col-span-5">
          우측 대본/자막 싱크 패널 + 검수 액션(승인 · 반려 · 부분 재생성)
        </div>
      </div>
    </div>
  );
}
